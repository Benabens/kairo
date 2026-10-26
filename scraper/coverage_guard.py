"""Garde-fou de couverture des firmes de tête (docs/couverture/RAPPORT.md).

Une firme de tête du catalogue (`top_firms.yaml`) est signalée au propriétaire quand Kairo ne
tient AUCUN stage ouvert venu de sa page carrière (les copies LinkedIn / Indeed ne comptent
pas : on ne peut pas les vérifier) et que sa source officielle :

- n'existe pas (`uncovered`) : conditions d'utilisation, défi anti-robot, plateforme illisible
  — la raison écrite au catalogue accompagne la ligne, tant qu'aucune source ne la couvre ;
- ou n'a pas été lue avec succès depuis `stale_days` jours (`stale`) : panne, adresse changée,
  board vidé — c'est l'alarme qui ne doit plus passer inaperçue (le trou Citadel du 20/10).

Le rapport part dans `scrape_run.source_metrics.coverage` (Réglages › propriétaire) et dans
le journal de l'ingestion. Lecture seule partout ; aucune migration.
"""

from __future__ import annotations

import os
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from dedupe import from_aggregator
from scoring import top_firms
from sources import registry

# Le scan est quotidien : trois jours sans lecture réussie, ce n'est plus un incident d'un jour.
STALE_DAYS = 3
# Les pannes d'abord (l'alarme), puis ce que Kairo ne lit pas, puis ce qui se suit à la main.
_ORDER = {"stale": 0, "uncovered": 1, "manual": 2}
_PAGE = 1000


@dataclass(frozen=True, slots=True)
class Gap:
    firm: str
    category: str
    kind: str  # "stale" (source en panne), "uncovered" (aucune source), "manual" (à la main)
    reason: str
    direct: int  # stages ouverts venus de sa page carrière
    copies: int  # stages ouverts repris d'un agrégateur
    last_ok_at: str | None = None
    sources: tuple[str, ...] = ()


def _when(value: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if value else None
    except ValueError:
        return None


def _official(source: str | None) -> bool:
    return str(source or "").startswith("ats:")


def gaps(
    catalogue: top_firms.Catalogue,
    sources: Iterable[dict],
    open_internships: Iterable[dict],
    *,
    now: datetime,
    stale_days: int = STALE_DAYS,
) -> list[Gap]:
    """`sources` : les sources actives du registre (`company`, `source`, `last_ok_at`,
    `last_error`) ; `open_internships` : les stages ouverts du catalogue (`company`,
    `source`). Rend les firmes à signaler, les pannes d'abord."""
    held: dict[str, list[int]] = {}
    for offer in open_internships:
        firm = catalogue.firm_of(offer.get("company"))
        if firm is not None:
            counts = held.setdefault(firm.name, [0, 0])
            counts[0] += _official(offer.get("source"))
            counts[1] += from_aggregator(offer.get("source"))
    by_firm: dict[str, list[dict]] = {}
    for row in sources:
        firm = catalogue.firm_of(row.get("company"))
        if firm is not None:
            by_firm.setdefault(firm.name, []).append(row)
    limit = now - timedelta(days=stale_days)
    out: list[Gap] = []
    for firm in catalogue.firms:
        direct, copies = held.get(firm.name, [0, 0])
        if direct:
            continue
        rows = by_firm.get(firm.name, [])
        if not rows:
            kind = "manual" if firm.manual else "uncovered"
            reason = firm.manual or firm.uncovered or "aucune source officielle au registre"
            out.append(Gap(firm.name, firm.category, kind, reason, direct, copies))
            continue
        read = [when for when in (_when(r.get("last_ok_at")) for r in rows) if when]
        last = max(read) if read else None
        if last is not None and last >= limit:
            continue  # lue récemment : rien d'ouvert, ce n'est pas un trou
        errors = sorted({str(r["last_error"]) for r in rows if r.get("last_error")})
        reason = (
            f"source non lue avec succès depuis plus de {stale_days} jours"
            if last
            else "source jamais lue avec succès"
        ) + (f" — {'; '.join(errors)}" if errors else "")
        out.append(
            Gap(
                firm.name,
                firm.category,
                "stale",
                reason,
                direct,
                copies,
                last.isoformat() if last else None,
                tuple(sorted(str(r.get("source")) for r in rows)),
            )
        )
    return sorted(out, key=lambda gap: _ORDER[gap.kind])


def report(found: list[Gap], *, now: datetime, stale_days: int = STALE_DAYS) -> dict:
    """Ce qui s'écrit dans `scrape_run.source_metrics.coverage` (JSON simple)."""
    return {
        "checked_at": now.isoformat(timespec="seconds"),
        "stale_days": stale_days,
        "gaps": [
            {
                "firm": gap.firm,
                "category": gap.category,
                "kind": gap.kind,
                "reason": gap.reason,
                "direct": gap.direct,
                "copies": gap.copies,
                "last_ok_at": gap.last_ok_at,
                "sources": list(gap.sources),
            }
            for gap in found
        ],
    }


def stale_days_setting() -> int:
    """`KAIRO_COVERAGE_STALE_DAYS` (entier ≥ 1), sinon trois jours."""
    try:
        return max(1, int(os.environ.get("KAIRO_COVERAGE_STALE_DAYS") or STALE_DAYS))
    except ValueError:
        return STALE_DAYS


def _open_internships(client: Any) -> list[dict]:
    """Les stages ouverts du catalogue partagé (ni expirés, ni ajoutés à la main)."""
    rows: list[dict] = []
    page = 0
    while True:
        batch = (
            client.table("opportunity")
            .select("company,source")
            .eq("space", "internship")
            .is_("expired_at", "null")
            .is_("added_by", "null")
            .order("id")
            .range(page * _PAGE, page * _PAGE + _PAGE - 1)
            .execute()
            .data
        )
        rows.extend(batch or [])
        if len(batch or []) < _PAGE:
            return rows
        page += 1


def check(
    client: Any, *, now: datetime | None = None, stale_days: int | None = None
) -> dict | None:
    """Le rapport de couverture d'après la base (registre, santé des sources, catalogue) ;
    None si la base ne répond pas — le run continue, le journal le dit."""
    now = now or datetime.now(UTC)
    days = stale_days or stale_days_setting()
    try:
        health = {
            (row.get("provider"), row.get("slug")): row
            for row in client.table(registry.TABLE)
            .select("provider,slug,last_ok_at,last_error")
            .execute()
            .data
            or []
        }
        sources = [
            {
                "company": target.name,
                "source": target.source,
                "last_ok_at": health.get((target.provider, target.slug), {}).get("last_ok_at"),
                "last_error": health.get((target.provider, target.slug), {}).get("last_error"),
            }
            for target in registry.targets(client)
        ]
        offers = _open_internships(client)
    except Exception as exc:  # noqa: BLE001 — le garde-fou n'arrête jamais un scan
        print(f"▸ couverture : ignorée ({type(exc).__name__}: {exc})")
        return None
    return report(gaps(top_firms.load(), sources, offers, now=now, stale_days=days),
                  now=now, stale_days=days)


def record(client: Any, run_id: str, metrics: dict, found: dict) -> None:
    """Joint le rapport aux métriques du run (`scrape_run.source_metrics.coverage`)."""
    client.table("scrape_run").update(
        {"source_metrics": {**(metrics or {}), "coverage": found}}
    ).eq("id", run_id).execute()


def describe(found: dict) -> list[str]:
    """Les lignes du journal de l'ingestion."""
    lines = []
    for gap in found.get("gaps") or []:
        label = {"stale": "EN PANNE", "manual": "suivie à la main"}.get(gap["kind"], "non couverte")
        lines.append(
            f"    · {gap['firm']} — {label} : {gap['reason']} "
            f"({gap['direct']} stage(s) de page carrière, {gap['copies']} copie(s))"
        )
    return lines
