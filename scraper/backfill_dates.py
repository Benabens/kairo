"""Backfill des dates d'événement (starts_at / ends_at) + purge des événements passés.

    uv run python backfill_dates.py                     # DRY-RUN : ce qui serait rempli
    uv run python backfill_dates.py --apply             # écrit starts_at/ends_at manquants
    uv run python backfill_dates.py --purge-past        # + liste (dry-run) le passé à purger
    uv run python backfill_dates.py --apply --purge-past

Les sources événementielles (MLH, Devpost, confs.tech) gardaient la fenêtre de
l'événement dans la description (« du 2026-09-26 au 2026-09-27 »,
« Soumissions : Jul 27 - 29, 2026 ») faute de colonnes dédiées (migration 010).
Ce script la récupère vers starts_at/ends_at :

- il ne touche JAMAIS `deadline` (date limite de candidature, autre sémantique) ;
- il n'écrase jamais une valeur déjà présente ;
- une description sans date laisse la ligne NULL — rien n'est inventé.

La purge retire les événements terminés depuis plus de `--grace-days` (7) jours
d'après ends_at (sinon starts_at), jamais ceux suivis au kanban. Dry-run par
défaut : rien n'est supprimé sans `--apply`.
"""

from __future__ import annotations

import argparse
import re
from collections import Counter
from datetime import date, timedelta

import db
from sources.devpost import _parse_period

# « Hackathon MLH · du 2026-09-26 au 2026-09-27 » / « Conférence · du … au … »
_ISO_RANGE = re.compile(r"du (\d{4}-\d{2}-\d{2}) au (\d{4}-\d{2}-\d{2})")
# « … — Soumissions : Jul 27 - 29, 2026 » (format Devpost, parseur de la source)
_SUBMISSIONS = re.compile(r"Soumissions : (.+?)(?: — |$)")


def parse_event_dates(description: str | None) -> tuple[str | None, str | None]:
    """(starts_at, ends_at) ISO extraits de la description, ou (None, None)."""
    text = description or ""
    m = _ISO_RANGE.search(text)
    if m:
        return m.group(1), m.group(2)
    m = _SUBMISSIONS.search(text)
    if m:
        return _parse_period(m.group(1).strip())
    return None, None


def fetch_events(client) -> list[dict]:
    rows: list[dict] = []
    page = 0
    while True:
        batch = (
            client.table("opportunity")
            .select("id,kind,source,title,description,deadline,starts_at,ends_at")
            .is_("added_by", "null")  # le catalogue, jamais l'offre privée d'un compte
            .in_("kind", list(db.EVENT_KINDS))
            .order("id")
            .range(page * 1000, page * 1000 + 999)
            .execute()
            .data
        )
        rows.extend(batch)
        if len(batch) < 1000:
            break
        page += 1
    return rows


def plan_backfill(rows: list[dict]) -> tuple[dict[tuple[str, str], list[str]], Counter]:
    """Ids à écrire, groupés par (starts_at, ends_at). Seules les lignes SANS
    starts_at sont candidates ; une valeur existante n'est jamais écrasée."""
    groups: dict[tuple[str, str], list[str]] = {}
    stats: Counter[str] = Counter()
    for r in rows:
        if r.get("starts_at"):
            stats["déjà renseigné"] += 1
            continue
        start, end = parse_event_dates(r.get("description"))
        if not start:
            stats["sans date (reste NULL)"] += 1
            continue
        groups.setdefault((start, end or start), []).append(r["id"])
        stats["à remplir"] += 1
    return groups, stats


def apply_backfill(client, groups: dict[tuple[str, str], list[str]]) -> int:
    written = 0
    for (start, end), ids in groups.items():
        for i in range(0, len(ids), 100):
            chunk = ids[i : i + 100]
            client.table("opportunity").update({"starts_at": start, "ends_at": end}).in_(
                "id", chunk
            ).execute()
            written += len(chunk)
    return written


def distribution(client) -> list[str]:
    """Répartition des dates par kind (total / deadline / starts_at / ends_at)."""
    rows: list[dict] = []
    page = 0
    while True:
        batch = (
            client.table("opportunity")
            .select("kind,deadline,starts_at,ends_at")
            .order("id")
            .range(page * 1000, page * 1000 + 999)
            .execute()
            .data
        )
        rows.extend(batch)
        if len(batch) < 1000:
            break
        page += 1
    total, dl, st, en = Counter(), Counter(), Counter(), Counter()
    for r in rows:
        total[r["kind"]] += 1
        dl[r["kind"]] += bool(r["deadline"])
        st[r["kind"]] += bool(r["starts_at"])
        en[r["kind"]] += bool(r["ends_at"])
    lines = [f"  {'kind':<18} {'total':>6} {'deadline':>9} {'starts_at':>10} {'ends_at':>8}"]
    for k in sorted(total):
        lines.append(f"  {k:<18} {total[k]:>6} {dl[k]:>9} {st[k]:>10} {en[k]:>8}")
    lines.append(
        f"  {'TOTAL':<18} {sum(total.values()):>6} {sum(dl.values()):>9} "
        f"{sum(st.values()):>10} {sum(en.values()):>8}"
    )
    return lines


def main() -> None:
    ap = argparse.ArgumentParser(description="Backfill starts_at/ends_at + purge du passé.")
    ap.add_argument("--apply", action="store_true", help="écrit réellement (sinon dry-run)")
    ap.add_argument("--purge-past", action="store_true",
                    help="retire les événements terminés depuis > grace-days (non suivis)")
    ap.add_argument("--grace-days", type=int, default=7)
    args = ap.parse_args()
    mode = "APPLIQUÉ" if args.apply else "DRY-RUN (aucune écriture)"

    client = db.get_client()
    rows = fetch_events(client)
    groups, stats = plan_backfill(rows)
    by_src = Counter(
        r["source"]
        for r in rows
        if not r.get("starts_at") and parse_event_dates(r.get("description"))[0]
    )

    print("=" * 64)
    print(f"Backfill des dates d'événement — {mode}")
    print("=" * 64)
    print(f"Événements en base : {len(rows)}")
    for k, v in stats.most_common():
        print(f"  {k:<26} : {v}")
    if by_src:
        detail = ", ".join(f"{src}={n}" for src, n in sorted(by_src.items()))
        print(f"  à remplir par source : {detail}")
    if args.apply and groups:
        n = apply_backfill(client, groups)
        print(f"▸ écrit : {n} ligne(s) (starts_at/ends_at) — deadline intouchée")

    if args.purge_past:
        cutoff = (date.today() - timedelta(days=args.grace_days)).isoformat()
        expired = db.fetch_expired_events(client, cutoff)
        print(f"\nÉvénements terminés avant {cutoff} (non suivis) : {len(expired)}")
        for r in expired[:8]:
            print(f"  · {r['source']:<18} {r['title'][:48]:<48} fin {db.event_end_date(r)}")
        if len(expired) > 8:
            print(f"  … et {len(expired) - 8} de plus")
        if args.apply and expired:
            n = db.delete_opportunities(client, [r["id"] for r in expired])
            print(f"▸ purgés : {n} événement(s) passé(s)")
        elif expired:
            print("→ Relance avec --apply --purge-past pour exécuter la purge.")

    print("\nRépartition des dates en base :")
    for line in distribution(client):
        print(line)
    print("=" * 64)


if __name__ == "__main__":
    main()
