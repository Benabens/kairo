"""Ajoute au catalogue des annonces Greenhouse précises, UNE LIGNE PAR ANNONCE.

    uv run python add_postings.py --board pinterest 8214745 8214757 …
    uv run python add_postings.py --board pinterest --dry-run 8214745

Chaque annonce est lue dans l'API publique du job board (`boards-api.greenhouse.io`) et
écrite avec la source `ats:greenhouse:<board>` et une clé `dedupe_hash` qui contient son
identifiant : deux annonces de même titre et même lieu restent deux offres (le catalogue les
fusionnait sous une seule dont l'URL alternait — bug Jane Street du 01/10), et la même
annonce vue ailleurs (LinkedIn) ne prend jamais la place de celle-ci. Relancer la commande
met la ligne à jour, sans doublon. Aucune note n'est inventée : le score reste vide jusqu'au
rattrapage (`rescore.py`).
"""

from __future__ import annotations

import argparse

from dotenv import load_dotenv

import apply_limits
import db
import reapply_delays
from apply.greenhouse import fetch_schema
from dedupe import posting_hash
from sources.ats import ATSBoardsSource, _location_name, _plain_text
from sources.base import decode_entities


def posting_row(job: dict, *, board: str, company: str | None = None) -> dict:
    """Annonce de l'API Greenhouse → ligne `opportunity` (clé propre à l'annonce)."""
    source = f"ats:greenhouse:{board}"
    title = decode_entities(str(job.get("title") or "").strip())
    company = decode_entities(company or str(job.get("company_name") or board).strip())
    location = decode_entities(_location_name(job.get("location")) or "Non précisé")
    kind = ATSBoardsSource._kind(title)
    return {
        "dedupe_hash": posting_hash(source, str(job.get("id") or ""), title, company, location),
        "space": "internship" if kind == "internship" else "job",
        "kind": kind,
        "title": title,
        "company": company,
        "location": location,
        "remote": ATSBoardsSource._remote(location),
        "url": str(job.get("absolute_url") or "").strip() or None,
        "description": _plain_text(job.get("content")) or None,
        "salary_min": None,
        "salary_max": None,
        "currency": None,
        "source": source,
        "posted_at": str(job.get("first_published") or "")[:10] or None,
        "deadline": str(job.get("application_deadline") or "")[:10] or None,
        "starts_at": None,
        "ends_at": None,
        "score": None,
        "score_reason": None,
        "score_version": None,
        "rule_action": None,
        "rule_flags": [],
    }


def main() -> None:
    load_dotenv(db.ROOT / ".env")
    ap = argparse.ArgumentParser(description="Ajoute des annonces Greenhouse au catalogue.")
    ap.add_argument("--board", required=True, help="identifiant du job board (ex. pinterest)")
    ap.add_argument("--company", help="nom affiché (défaut : celui que donne l'API)")
    ap.add_argument("--dry-run", action="store_true", help="lit et affiche, n'écrit rien")
    ap.add_argument("ids", nargs="+", help="identifiants des annonces")
    args = ap.parse_args()

    rows = []
    for job_id in args.ids:
        try:
            job = fetch_schema(args.board, job_id)
        except Exception as exc:  # noqa: BLE001 — annonce retirée, réseau coupé : on le dit
            print(f"  ✗ {job_id} : injoignable ({type(exc).__name__})")
            continue
        row = posting_row(job, board=args.board, company=args.company)
        rows.append(row)
        print(f"  · {job_id} — {row['title']} ({row['location']}) → {row['space']}")
    if args.dry_run or not rows:
        print(f"{len(rows)} annonce(s) lue(s), rien d'écrit.")
        return
    client = db.get_client()
    report = db.upsert_opportunities(client, rows)
    # Comme l'ingestion : le plafond de candidatures que l'annonce énonce (migration 111).
    apply_limits.sync(client, rows)
    reapply_delays.sync(client, rows)  # et son délai de recandidature (migration 151)
    print(
        f"Catalogue : {report.inserted} ajoutée(s), {report.updated} mise(s) à jour, "
        f"{report.unchanged} inchangée(s)"
        + (f" — erreurs : {report.errors}" if report.errors else "")
    )


if __name__ == "__main__":
    main()
