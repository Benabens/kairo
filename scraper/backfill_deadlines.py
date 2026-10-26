"""Backfill de `deadline` (date limite de candidature) depuis les descriptions.

    uv run python backfill_deadlines.py            # DRY-RUN : ce qui serait rempli
    uv run python backfill_deadlines.py --apply    # écrit les deadlines manquantes
    uv run python backfill_deadlines.py --show 30  # plus d'exemples dans le rapport

Le scraper extrait désormais la deadline à chaque run (`deadlines.py`, appelé
par run.py) ; ce script rattrape les offres déjà en base. Règles :

- seules les lignes SANS deadline sont candidates — une valeur posée par la
  source (CFP d'une conférence, clôture d'un programme) n'est jamais écrasée ;
- les événements (hackathons, conférences) sont hors périmètre : leurs dates
  vivent dans starts_at/ends_at (migration 010) ;
- une description sans formule explicite et datée laisse la ligne NULL —
  rien n'est inventé ; la date de publication (sinon de scrape) sert de
  référence de plausibilité.

Dry-run par défaut : rien n'est écrit sans `--apply`.
"""

from __future__ import annotations

import argparse
from collections import Counter
from datetime import date

import db
from deadlines import _PHRASE_RE, extract_deadline

_SELECT = "id,kind,source,title,posted_at,scraped_at,deadline,description"
# Pré-filtre côté base (ilike, insensible à la casse) : évite de rapatrier les
# descriptions sans formule de clôture. Volontairement court — chaque motif est
# un parcours complet de la table, et le free tier coupe au-delà de ~8 s ; en
# cas de timeout on relit tout, par pages plus petites, et les regex de
# `deadlines.py` font le tri.
_COARSE_TERMS = [
    "deadline", "closing date", "no later than", "open until", "applications close",
    "date limite", "clôture des candidatures", "sluitingsdatum", "bewerbungsfrist",
]


def _coarse_filter() -> str:
    parts = ",".join(f'description.ilike."*{t}*"' for t in _COARSE_TERMS)
    return parts


def fetch_candidates(client, coarse: bool = True, page_size: int = 1000) -> list[dict]:
    """Offres sans deadline, hors événements, avec description — pré-filtrées
    sur les formules de clôture si `coarse` — paginées par `page_size`."""
    rows: list[dict] = []
    page = 0
    while True:
        q = (
            client.table("opportunity")
            .select(_SELECT)
            .is_("added_by", "null")  # le catalogue, jamais l'offre privée d'un compte
            .is_("deadline", "null")
            .not_.is_("description", "null")
            .not_.in_("kind", list(db.DEADLINE_SKIP_KINDS))
        )
        if coarse:
            q = q.or_(_coarse_filter())
        batch = (
            q.order("id").range(page * page_size, page * page_size + page_size - 1)
            .execute().data
        )
        rows.extend(batch)
        if len(batch) < page_size:
            break
        page += 1
    return rows


def fetch_candidates_resilient(client) -> list[dict]:
    """Pré-filtre d'abord ; si la base coupe (statement timeout), relit tout
    par pages de 500 — plus long, jamais bloquant."""
    try:
        return fetch_candidates(client)
    except Exception as exc:  # noqa: BLE001 — APIError 57014 ou réseau
        if "57014" not in str(exc) and "timeout" not in str(exc).lower():
            raise
        print("  (pré-filtre trop lent pour la base — relecture complète par pages de 500)")
        return fetch_candidates(client, coarse=False, page_size=500)


def _reference(row: dict) -> str | None:
    """Publication si connue, sinon premier passage du scraper."""
    return row.get("posted_at") or (row.get("scraped_at") or "")[:10] or None


def plan_backfill(
    rows: list[dict], today: date | None = None
) -> tuple[dict[str, list[str]], Counter]:
    """Ids à écrire, groupés par deadline ISO ; une valeur existante n'est
    jamais écrasée, un événement jamais touché."""
    groups: dict[str, list[str]] = {}
    stats: Counter[str] = Counter()
    for r in rows:
        if r.get("deadline"):
            stats["déjà renseignée"] += 1
            continue
        if r.get("kind") in db.DEADLINE_SKIP_KINDS:
            stats["événement (hors périmètre)"] += 1
            continue
        found = extract_deadline(r.get("description"), posted_at=_reference(r), today=today)
        if not found:
            stats["sans date explicite (reste NULL)"] += 1
            continue
        groups.setdefault(found, []).append(r["id"])
        stats["à remplir"] += 1
    return groups, stats


def apply_backfill(client, groups: dict[str, list[str]]) -> int:
    written = 0
    for deadline, ids in groups.items():
        for i in range(0, len(ids), 100):
            chunk = ids[i : i + 100]
            client.table("opportunity").update({"deadline": deadline}).in_("id", chunk).execute()
            written += len(chunk)
    return written


def _excerpt(description: str | None, width: int = 70) -> str:
    """La formule de clôture et ce qui la suit — pour contrôler à l'œil."""
    text = " ".join((description or "").split())
    m = _PHRASE_RE.search(text)
    if not m:
        return text[:width]
    return text[m.start() : m.start() + width]


def coverage(client) -> list[str]:
    """Deadlines renseignées par espace (total / avec deadline)."""
    lines = []
    for space in ("internship", "job", "program"):
        base = client.table("opportunity").select("id", count="exact", head=True).eq("space", space)
        total = base.execute().count or 0
        with_dl = (
            client.table("opportunity").select("id", count="exact", head=True)
            .eq("space", space).not_.is_("deadline", "null").execute().count or 0
        )
        lines.append(f"  {space:<11} {with_dl:>5} / {total:<6} avec deadline")
    return lines


def main() -> None:
    ap = argparse.ArgumentParser(description="Backfill des deadlines de candidature.")
    ap.add_argument("--apply", action="store_true", help="écrit réellement (sinon dry-run)")
    ap.add_argument("--show", type=int, default=12, help="exemples affichés")
    args = ap.parse_args()
    mode = "APPLIQUÉ" if args.apply else "DRY-RUN (aucune écriture)"

    client = db.get_client()
    rows = fetch_candidates_resilient(client)
    groups, stats = plan_backfill(rows)
    found = {rid for ids in groups.values() for rid in ids}
    by_src = Counter(r["source"].split(":")[0] for r in rows if r["id"] in found)

    print("=" * 64)
    print(f"Backfill des deadlines de candidature — {mode}")
    print("=" * 64)
    print(f"Candidates (sans deadline, description évoquant une clôture) : {len(rows)}")
    for k, v in stats.most_common():
        print(f"  {k:<36} : {v}")
    if by_src:
        detail = ", ".join(f"{src}={n}" for src, n in sorted(by_src.items()))
        print(f"  à remplir par source : {detail}")

    shown = 0
    by_id = {r["id"]: r for r in rows}
    for deadline in sorted(groups):
        for rid in groups[deadline]:
            if shown >= args.show:
                break
            r = by_id[rid]
            print(f"  · {deadline}  {r['source'][:14]:<14} {r['title'][:38]:<38} "
                  f"« {_excerpt(r['description'])} »")
            shown += 1
    if len(found) > shown:
        print(f"  … et {len(found) - shown} de plus")

    if args.apply and groups:
        n = apply_backfill(client, groups)
        print(f"▸ écrit : {n} deadline(s) — aucune valeur existante touchée")
    elif groups:
        print("→ Relance avec --apply pour écrire.")

    print("\nCouverture des deadlines en base :")
    for line in coverage(client):
        print(line)
    print("=" * 64)


if __name__ == "__main__":
    main()
