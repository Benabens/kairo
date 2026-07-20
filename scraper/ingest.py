"""Ingestion du CSV scoré dans Supabase (Étape 3).

    uv run python ingest.py                      # dernier output/scored_*.csv
    uv run python ingest.py output/scored_x.csv  # CSV précis
    uv run python ingest.py --dry-run            # mapping + compte-rendu, zéro écriture

1. seed de la ligne unique `profile` depuis profile.yaml (upsert) ;
2. upsert des offres dans `opportunity` (clé `dedupe_hash`, idempotent) — les
   offres écartées par les règles sont insérées aussi avec leur score 0 : on
   garde la trace ;
3. journalise un `scrape_run` (trigger='manual') ;
4. imprime le compte-rendu : insérés / mis à jour / inchangés, répartition par
   espace et par palier de score.
"""

from __future__ import annotations

import argparse
import csv
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import yaml

import db
from dedupe import content_hash

ROOT = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT / "output"
PROFILE_PATH = ROOT / "profile.yaml"

# `kind` scoré → kind SPEC.md §4. Le scoring produit un kind générique
# 'program' ; en base on retient le kind SPEC le plus proche.
KIND_ALIASES = {"program": "excellence_program"}
# Espace UI par kind : tout ce qui n'est ni stage ni emploi va dans « Programmes ».
SPACE_BY_KIND = {"internship": "internship", "job": "job"}

SPACE_LABELS = {"internship": "Stages", "job": "Jobs", "program": "Programmes"}
SCORE_BUCKETS = [(80, "80-100"), (60, "60-79"), (40, "40-59"), (20, "20-39"), (0, "0-19")]


def latest_scored_csv() -> Path | None:
    candidates = sorted(OUTPUT_DIR.glob("scored_*.csv"))
    return candidates[-1] if candidates else None


def load_profile() -> dict:
    with PROFILE_PATH.open(encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def _int_or_none(value: str | None) -> int | None:
    value = (value or "").strip()
    return int(float(value)) if value else None


def to_payload(row: dict) -> dict:
    """Ligne CSV scorée → ligne `opportunity` (kind corrigé prioritaire)."""
    kind_raw = (row.get("kind_corrigé") or row.get("kind_corrige") or row.get("kind") or "").strip()
    kind = KIND_ALIASES.get(kind_raw, kind_raw) or "internship"
    title = (row.get("title") or "").strip()
    company = (row.get("company") or "").strip()
    location = (row.get("location") or "").strip()
    flags = (row.get("rule_flags") or "").strip()
    return {
        "dedupe_hash": content_hash(title, company, location),
        "space": SPACE_BY_KIND.get(kind, "program"),
        "kind": kind,
        "title": title,
        "company": company,
        "location": location,
        "remote": (row.get("remote") or "").strip().lower() == "true",
        "url": (row.get("url") or "").strip() or None,
        "description": (row.get("description") or "").strip() or None,
        "salary_min": _int_or_none(row.get("salary_min")),
        "salary_max": _int_or_none(row.get("salary_max")),
        "currency": (row.get("currency") or "").strip() or None,
        "source": (row.get("source") or "").strip(),
        "posted_at": (row.get("posted_at") or "").strip() or None,
        "score": max(0, min(100, int(float(row.get("score") or 0)))),
        "score_reason": (row.get("reason") or "").strip(),
        "rule_action": (row.get("rule_action") or "").strip() or None,
        "rule_flags": flags.split(";") if flags else [],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Ingestion du CSV scoré dans Supabase (Étape 3).")
    ap.add_argument("csv", nargs="?", help="CSV scoré (défaut : dernier output/scored_*.csv)")
    ap.add_argument("--dry-run", action="store_true", help="mapping seul, aucune écriture")
    args = ap.parse_args()

    started = datetime.now(UTC)
    in_path = Path(args.csv) if args.csv else latest_scored_csv()
    if not in_path or not in_path.exists():
        raise SystemExit("Aucun CSV scoré. Lance d'abord `uv run python score.py`.")

    with in_path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    payloads = [to_payload(r) for r in rows]

    # Défensif : hash ET url sont des clés uniques en base, un doublon intra-CSV
    # ferait échouer le lot entier ("cannot affect row a second time"). On garde
    # la 1re occurrence (le CSV est trié par score décroissant).
    unique: dict[str, dict] = {}
    seen_urls: set[str] = set()
    for p in payloads:
        if p["dedupe_hash"] in unique or (p["url"] and p["url"] in seen_urls):
            continue
        unique[p["dedupe_hash"]] = p
        if p["url"]:
            seen_urls.add(p["url"])
    dupes = len(payloads) - len(unique)
    payloads = list(unique.values())

    scored_count = sum(1 for p in payloads if p["rule_action"] != "drop")
    per_space = Counter(p["space"] for p in payloads)
    buckets: Counter[str] = Counter()
    for p in payloads:
        buckets[next(label for floor, label in SCORE_BUCKETS if p["score"] >= floor)] += 1

    print("=" * 64)
    print(f"Kairo ingestion — run {started:%Y-%m-%d %H:%M} UTC")
    print(f"Entrée : {in_path.name}  ({len(rows)} lignes"
          + (f", {dupes} doublon(s) de hash ignoré(s)" if dupes else "") + ")")
    print("=" * 64)

    if args.dry_run:
        print("\n--dry-run : aucune écriture. Aperçu du mapping :")
        for p in payloads[:3]:
            print(f"  {p['score']:>3}  {p['space']:<10}  {p['kind']:<18}  {p['title'][:48]}")
    else:
        client = db.get_client()

        profile_state = db.upsert_profile(client, load_profile())
        print(f"\n▸ profile : {profile_state}")

        print(f"▸ opportunity : upsert de {len(payloads)} offres…")
        report = db.upsert_opportunities(client, payloads)

        finished = datetime.now(UTC)
        run_id = db.insert_scrape_run(client, {
            "started_at": started.isoformat(),
            "finished_at": finished.isoformat(),
            "trigger": "manual",
            "new_count": report.inserted,
            "scored_count": scored_count,
            "alerts_sent": 0,
            "cost_usd": 0,
            "errors": report.errors[:20],
        })

        print(f"▸ scrape_run : {run_id}")
        print("\n" + "-" * 64)
        print(f"Insérées   : {report.inserted}")
        print(f"Mises à jour : {report.updated}")
        print(f"Inchangées : {report.unchanged}")
        if report.errors:
            print(f"Erreurs    : {len(report.errors)}")
            for e in report.errors[:10]:
                print(f"  · {e}")

    print("\nPar espace :")
    for space in ("internship", "job", "program"):
        print(f"  {SPACE_LABELS[space]:<11} : {per_space.get(space, 0):>4}")

    print("\nPar palier de score :")
    total = max(1, len(payloads))
    for _, label in SCORE_BUCKETS:
        n = buckets.get(label, 0)
        print(f"  {label:>6} : {n:>4}  {'█' * round(n / total * 40)}")
    print(f"\ndont scorées LLM (non écartées par les règles) : {scored_count}")

    elapsed = (datetime.now(UTC) - started).total_seconds()
    print("\n" + "=" * 64)
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 64)


if __name__ == "__main__":
    main()
