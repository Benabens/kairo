"""Garde-fou du quota Supabase (docs/egress.md § Garde-fou) : relevé quotidien, projection, alertes.

    uv run python quota_guard.py            # relevé, alertes, drapeau (fin de `cron.py digest`)
    uv run python quota_guard.py --dry-run  # relevé et décision au journal, rien d'écrit

Le 13/11/2026, le projet a passé son quota d'egress (5,55 Go / 5 Go) : tous les services ont
répondu 402 jusqu'à la fin du cycle, et personne ne l'a vu venir. Ce relevé lit chaque jour l'usage
de l'organisation (egress, egress en cache, ingestion de logs, taille de la base, MAU), projette la
fin du cycle (du 13 au 13, ou les dates de l'abonnement quand l'API les donne) et prévient Ben à
60 % puis 80 %, réalisé OU projeté, une fois par seuil, par mesure et par cycle. À 80 % sur une
mesure que les lectures font monter (egress, egress en cache, logs), il allume le mode sobre
(`kairo_config.sober_mode`, contrat de lecture : `sober.py`), éteint au premier relevé d'un
nouveau cycle sous 80 %.

Source : l'API de gestion n'a AUCUN endpoint public (v1) d'usage ni de cycle (OpenAPI relu le
30/11/2026). Le relevé lit donc les routes du tableau de bord (`/platform/organizations/{slug}/
usage`, `/usage/daily`, `/billing/subscription`, code de `supabase/apps/studio`), avec le jeton
d'accès personnel `SUPABASE_ACCESS_TOKEN`. Routes non contractuelles : un refus (401/403) ou une
forme inattendue fait échouer le relevé en le disant (sortie 1, l'e-mail d'échec de la passe le
porte) ; jamais un relevé deviné.

Sans `SUPABASE_ACCESS_TOKEN` : une ligne au journal, sortie 0 (le service tourne avant que Cowork
ait posé le jeton). Base injoignable (402) : les alertes se décident sans état, par le relevé de
la veille recalculé depuis la série journalière (pas de doublon), et le mode sobre ne s'écrit pas.
"""

from __future__ import annotations

import argparse
import calendar
import os
import sys
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from urllib.parse import urlparse

API = "https://api.supabase.com"
THRESHOLDS = (60, 80)
SOBER_AT = 80
ANCHOR_DAY = 13  # le cycle du plan gratuit court du 13 au 13 (relevé le 30/11/2026)
RECENT_DAYS = 3  # rythme récent : la moyenne des 3 derniers jours complets
MIN_DAYS_TO_PROJECT = 2  # avant 2 jours de cycle, la projection n'est qu'un bruit : réalisé seul


@dataclass(frozen=True, slots=True)
class Metric:
    key: str  # nom de la mesure dans l'API (`PricingMetric` du tableau de bord)
    label: str
    unit: str  # "Go" (octets côté API) ou "" (un compte)
    free: float  # quota du plan gratuit, dans l'unité de `usage` (Go, ou compte) : repli seulement
    cumulative: bool  # grandit tout le cycle (projetable) ; sinon un niveau (taille de la base)
    sober: bool  # le mode sobre (moins de lectures) la fait baisser


METRICS = (
    Metric("EGRESS", "Egress", "Go", 5, True, True),
    Metric("CACHED_EGRESS", "Egress en cache", "Go", 5, True, True),
    Metric("LOG_INGESTION", "Ingestion de logs", "Go", 1, True, True),
    Metric("DATABASE_SIZE", "Taille de la base", "Go", 0.5, False, False),
    Metric("MONTHLY_ACTIVE_USERS", "Comptes actifs du mois (MAU)", "", 50_000, True, False),
)
BY_KEY = {m.key: m for m in METRICS}


@dataclass(frozen=True, slots=True)
class Reading:
    metric: Metric
    usage: float  # réalisé, dans l'unité de l'API (Go ou compte)
    limit: float
    projected: float  # fin de cycle, même unité ; = usage pour un niveau

    @property
    def ratio(self) -> float:
        return self.usage / self.limit if self.limit else 0.0

    @property
    def projected_ratio(self) -> float:
        return self.projected / self.limit if self.limit else 0.0

    @property
    def level(self) -> float:
        """Ce qui compte pour un seuil : le pire du réalisé et du projeté, en %."""
        return 100 * max(self.ratio, self.projected_ratio)


# --- Cycle et projection (purs, testés sans réseau) ------------------------------------------


def cycle_bounds(now: datetime, anchor: int = ANCHOR_DAY) -> tuple[datetime, datetime]:
    """Le cycle qui contient `now` : du jour `anchor` 00:00 UTC au même jour du mois suivant."""

    def at(year: int, month: int) -> datetime:
        day = min(anchor, calendar.monthrange(year, month)[1])
        return datetime(year, month, day, tzinfo=UTC)

    def shift(year: int, month: int, by: int) -> tuple[int, int]:
        n = year * 12 + month - 1 + by
        return n // 12, n % 12 + 1

    here = at(now.year, now.month)
    if now >= here:
        return here, at(*shift(now.year, now.month, 1))
    return at(*shift(now.year, now.month, -1)), here


def projection_factor(
    daily: dict[date, float], start: datetime, end: datetime, now: datetime
) -> float:
    """Total projeté en fin de cycle / réalisé, d'après la série journalière (unités brutes).

    Rythme retenu : le plus fort de la moyenne du cycle et de celle des 3 derniers jours complets
    (une montée en fin de cycle, comme fin novembre, ne se lisse pas dans la moyenne). Sans série
    exploitable : extrapolation linéaire du réalisé. Avant 2 jours de cycle : 1 (réalisé seul)."""
    elapsed = (now - start).total_seconds() / 86_400
    remaining = max(0.0, (end - now).total_seconds() / 86_400)
    if elapsed < MIN_DAYS_TO_PROJECT:
        return 1.0
    days = {d: v for d, v in daily.items() if start.date() <= d <= now.date()}
    realized = sum(days.values())
    if realized <= 0:
        return 1.0 + remaining / elapsed
    full = sorted(d for d in days if d < now.date())[-RECENT_DAYS:]
    recent = sum(days[d] for d in full) / len(full) if full else 0.0
    rate = max(realized / elapsed, recent)
    return (realized + rate * remaining) / realized


def readings(
    usages: Iterable[dict[str, Any]],
    daily: dict[str, dict[date, float]],
    start: datetime,
    end: datetime,
    now: datetime,
) -> list[Reading]:
    """Une lecture par mesure suivie, d'après `/usage` (réalisé, quota) et `/usage/daily`."""
    out = []
    for row in usages:
        metric = BY_KEY.get(str(row.get("metric", "")))
        if metric is None or row.get("unlimited"):
            continue
        usage = float(row.get("usage") or 0)
        limit = float(row.get("pricing_free_units") or 0) or metric.free
        factor = (
            projection_factor(daily.get(metric.key, {}), start, end, now)
            if metric.cumulative
            else 1.0
        )
        out.append(Reading(metric, usage, limit, usage * factor))
    order = {m.key: i for i, m in enumerate(METRICS)}
    return sorted(out, key=lambda r: order[r.metric.key])


def yesterday(rows: list[Reading], daily: dict[str, dict[date, float]], start, end, now):
    """Les lectures telles qu'elles étaient un jour plus tôt (série sans le dernier jour) : de quoi
    dire, sans état, qu'un seuil vient d'être franchi."""
    before = now - timedelta(days=1)
    out = []
    for r in rows:
        series = daily.get(r.metric.key, {})
        last = max(series) if series else None
        if not r.metric.cumulative or last is None:
            out.append(r)
            continue
        total = sum(v for d, v in series.items() if d >= start.date())
        kept = {d: v for d, v in series.items() if d != last}
        share = (total - series[last]) / total if total > 0 else 1.0
        usage = r.usage * share
        out.append(
            Reading(r.metric, usage, r.limit, usage * projection_factor(kept, start, end, before))
        )
    return out


# --- Décision (pure) ----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class Decision:
    alerts: list[tuple[Reading, int]]  # (mesure, seuil franchi) à annoncer dans CET e-mail
    sober: bool
    state: dict[str, Any]


def crossed(r: Reading) -> list[int]:
    return [t for t in THRESHOLDS if r.level >= t]


def decide(
    rows: list[Reading],
    state: dict[str, Any] | None,
    cycle: str,
    *,
    previous: list[Reading] | None = None,
    sober_was: bool = False,
    now: datetime | None = None,
) -> Decision:
    """Seuils à annoncer et mode sobre.

    Avec un état (`kairo_config.quota_guard`) : un seuil s'annonce une fois par mesure et par
    cycle ; le mode sobre, allumé dans un cycle, y reste (pas de clignotement d'un jour à l'autre
    quand la projection oscille) et repart de zéro au cycle suivant. Sans état (base injoignable,
    `state=None`) : on annonce seulement un seuil franchi depuis la veille (`previous`)."""
    same = bool(state) and state.get("cycle") == cycle
    alerted: dict[str, list[int]] = (
        {k: list(v) for k, v in state.get("alerted", {}).items()} if same else {}
    )
    alerts = []
    before = {p.metric.key: p for p in previous or []}
    for r in rows:
        for t in crossed(r):
            if state is None:
                was = before.get(r.metric.key)
                if was is not None and was.level >= t:
                    continue
            elif t in alerted.get(r.metric.key, []):
                continue
            alerts.append((r, t))
            alerted.setdefault(r.metric.key, []).append(t)
    sober_now = any(r.metric.sober and r.level >= SOBER_AT for r in rows)
    sober = sober_now or (same and bool(state.get("sober")) and sober_was)
    new_state = {
        "cycle": cycle,
        "alerted": alerted,
        "sober": sober,
        "at": (now or datetime.now(UTC)).isoformat(timespec="seconds"),
        "last": {
            r.metric.key: {"ratio": round(r.ratio, 4), "projected": round(r.projected_ratio, 4)}
            for r in rows
        },
    }
    return Decision(alerts, sober, new_state)


# --- E-mail -------------------------------------------------------------------------------------


def fmt(value: float, unit: str) -> str:
    if unit == "Go":
        return f"{value:.2f}".replace(".", ",") + " Go"
    return f"{value:,.0f}".replace(",", " ")


def describe(r: Reading) -> tuple[str, ...]:
    lines = [
        f"Réalisé : {fmt(r.usage, r.metric.unit)} / {fmt(r.limit, r.metric.unit)} "
        f"({100 * r.ratio:.0f} %)"
    ]
    if r.metric.cumulative:
        lines.append(
            f"Projection fin de cycle : {fmt(r.projected, r.metric.unit)} "
            f"({100 * r.projected_ratio:.0f} %)"
        )
    return tuple(lines)


def message(
    decision: Decision, rows: list[Reading], end: datetime, org: str, *, sober_written: bool
):
    from notify.ops import Item, ops_mail

    top = max(t for _, t in decision.alerts)
    names = ", ".join(dict.fromkeys(r.metric.label.lower() for r, _ in decision.alerts))
    last_day = (end - timedelta(days=1)).date()
    if decision.sober and sober_written:
        sober = (
            "Mode sobre ALLUMÉ (kairo_config.sober_mode) : les workers et l'app espacent leurs "
            "lectures jusqu'au prochain cycle."
        )
    elif decision.sober:
        sober = (
            "Mode sobre à allumer, mais la base n'a pas pu l'écrire : poser "
            "KAIRO_SOBER_MODE=1 sur les services Railway et les LaunchAgents du Mac."
        )
    else:
        sober = "Mode sobre éteint (il s'allume à 80 % d'egress ou de logs)."
    return ops_mail(
        f"Quota Supabase : {top} % ({names})",
        title=f"Quota Supabase : seuil de {top} % atteint",
        why=(
            f"Le relevé du jour (réalisé ou projeté jusqu'au {last_day:%d/%m}) passe {top} % "
            "du plan gratuit. Au-delà de 100 %, tout Kairo répond 402 jusqu'au cycle suivant."
        ),
        items=[Item(r.metric.label, describe(r)) for r in rows],
        paragraphs=[sober, "Que faire : docs/egress.md (§ Garde-fou, § Si le seuil sonne)."],
        button=("Ouvrir l'usage Supabase", f"https://supabase.com/dashboard/org/{org}/usage"),
        note="Relevé quotidien : étape quota_guard.py du service kairo-digest (08:15 UTC).",
    )


# --- Réseau et base -----------------------------------------------------------------------------


class GuardError(RuntimeError):
    """Relevé impossible : le message dit pourquoi, sans jamais citer le jeton."""


def project_ref(env=os.environ) -> str:
    ref = env.get("SUPABASE_PROJECT_REF")
    if ref:
        return ref
    host = urlparse(env.get("SUPABASE_URL", "")).hostname or ""
    if host.endswith(".supabase.co"):
        return host.split(".")[0]
    raise GuardError("SUPABASE_PROJECT_REF (ou SUPABASE_URL) manquant : projet inconnu.")


class Api:
    """Les quatre lectures du relevé, avec le jeton d'accès personnel."""

    def __init__(self, token: str, http: Any = None) -> None:
        import httpx

        self._http = http or httpx.Client(
            base_url=API, timeout=30, headers={"Authorization": f"Bearer {token}"}
        )

    def get(self, path: str, **params: str) -> Any:
        res = self._http.get(path, params=params or None)
        if res.status_code in (401, 403):
            raise GuardError(
                f"{path} refuse le jeton ({res.status_code}) : SUPABASE_ACCESS_TOKEN expiré, ou "
                "route du tableau de bord fermée aux jetons personnels (docs/egress.md)."
            )
        if res.status_code >= 400:
            raise GuardError(f"{path} : HTTP {res.status_code}")
        return res.json()

    def org_slug(self, ref: str) -> str:
        slug = os.environ.get("SUPABASE_ORG_SLUG") or self.get(f"/v1/projects/{ref}").get(
            "organization_slug"
        )
        if not slug:
            raise GuardError("organisation du projet introuvable (organization_slug absent).")
        return slug

    def cycle(self, slug: str, now: datetime) -> tuple[datetime, datetime]:
        """Les dates de l'abonnement si l'API les donne, sinon le cycle du 13 au 13."""
        try:
            sub = self.get(f"/platform/organizations/{slug}/billing/subscription")
            start = datetime.fromtimestamp(int(sub["current_period_start"]), UTC)
            end = datetime.fromtimestamp(int(sub["current_period_end"]), UTC)
            if start <= now < end:
                return start, end
        except (GuardError, KeyError, TypeError, ValueError):
            pass
        return cycle_bounds(now)

    def usage(self, slug: str, start: datetime, end: datetime) -> list[dict[str, Any]]:
        body = self.get(
            f"/platform/organizations/{slug}/usage", start=start.isoformat(), end=end.isoformat()
        )
        rows = body.get("usages") if isinstance(body, dict) else None
        if not isinstance(rows, list) or not any(r.get("metric") in BY_KEY for r in rows):
            raise GuardError("/usage : réponse sans `usages[].metric` connu (forme changée ?).")
        return rows

    def daily(self, slug: str, start: datetime, end: datetime) -> dict[str, dict[date, float]]:
        """Série journalière brute par mesure ; vide si la route manque (projection linéaire)."""
        try:
            body = self.get(
                f"/platform/organizations/{slug}/usage/daily",
                start=start.isoformat(),
                end=end.isoformat(),
            )
        except GuardError as exc:
            print(f"Série journalière illisible ({exc}) : projection linéaire.")
            return {}
        out: dict[str, dict[date, float]] = {}
        for row in body.get("usages", []) if isinstance(body, dict) else []:
            try:
                day = date.fromisoformat(str(row["date"])[:10])
                value = float(row.get("usage_original", row.get("usage", 0)) or 0)
            except (KeyError, TypeError, ValueError):
                continue
            per = out.setdefault(str(row.get("metric", "")), {})
            per[day] = per.get(day, 0.0) + value
        return out


def read_state(client: Any) -> tuple[dict[str, Any] | None, bool]:
    """(état, mode sobre en base) ; (None, False) si la base ne répond pas (402…)."""
    try:
        rows = client.table("kairo_config").select("quota_guard,sober_mode").limit(1).execute().data
    except Exception as exc:  # noqa: BLE001
        print(f"État illisible ({type(exc).__name__}) : décision sans état (série de la veille).")
        return None, False
    row = rows[0] if rows else {}
    return dict(row.get("quota_guard") or {}), bool(row.get("sober_mode"))


def write_state(client: Any, decision: Decision, sober_was: bool, now: datetime) -> bool:
    patch: dict[str, Any] = {"quota_guard": decision.state, "sober_mode": decision.sober}
    if decision.sober != sober_was:
        patch["sober_since"] = now.isoformat() if decision.sober else None
    try:
        client.table("kairo_config").update(patch).eq("id", True).execute()
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"État non écrit ({type(exc).__name__}) : les alertes de demain se décideront sans.")
        return False


# --- Passe ------------------------------------------------------------------------------------


def run(
    api: Api,
    client: Any,
    *,
    notify: Callable[[str, str, str], None],
    now: datetime | None = None,
    dry: bool = False,
) -> int:
    now = now or datetime.now(UTC)
    ref = project_ref()
    slug = api.org_slug(ref)
    start, end = api.cycle(slug, now)
    daily = api.daily(slug, start, end)
    rows = readings(api.usage(slug, start, end), daily, start, end, now)
    for r in rows:
        print(f"{r.metric.label} : {' · '.join(describe(r))}")
    state, sober_was = read_state(client) if client is not None else (None, False)
    previous = yesterday(rows, daily, start, end, now) if state is None else None
    decision = decide(
        rows, state, start.date().isoformat(), previous=previous, sober_was=sober_was, now=now
    )
    print(
        f"Cycle {start:%d/%m} → {end:%d/%m} · mode sobre : {'oui' if decision.sober else 'non'} · "
        f"à annoncer : {[f'{r.metric.key} {t} %' for r, t in decision.alerts] or 'rien'}"
    )
    if dry:
        return 0
    written = state is not None and write_state(client, decision, sober_was, now)
    if decision.alerts:
        mail = message(decision, rows, end, slug, sober_written=written)
        notify(mail.subject, mail.text, mail.html)
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "--dry-run", action="store_true", help="relevé et décision au journal seulement"
    )
    args = ap.parse_args(argv)
    token = os.environ.get("SUPABASE_ACCESS_TOKEN")
    if not token:
        print("Pas de SUPABASE_ACCESS_TOKEN : relevé du quota Supabase désactivé (docs/egress.md).")
        return 0
    client = None
    if os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
        from supabase import create_client

        client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])
    from cron import email_owner

    try:
        return run(Api(token), client, notify=email_owner, dry=args.dry_run)
    except GuardError as exc:
        print(f"Relevé du quota impossible : {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
