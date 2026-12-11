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
import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path

import yaml

import apply_limits
import coverage_guard
import db
import personal
import reapply_delays
import registry_jobs
from dedupe import offer_hash
from scoring import ranking
from sources.base import decode_entities

ROOT = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT / "output"
PROFILE_PATH = ROOT / "profile.yaml"

# `kind` scoré → kind SPEC.md §4. Le scoring produit un kind générique
# 'program' ; en base on retient le kind SPEC le plus proche.
KIND_ALIASES = {"program": "excellence_program"}
# Espace UI par kind : tout ce qui n'est ni stage ni emploi va dans « Programmes ».
SPACE_BY_KIND = {"internship": "internship", "job": "job"}
# Kinds posés par les sources custom (hackathons, confs, crédits API, programmes
# du watcher) : le LLM ne connaît que internship/job/program, sa « correction »
# ne doit jamais les écraser ni les sortir de l'espace Programmes.
NON_CORRECTABLE_KINDS = {"hackathon", "conference", "api_credits", "scholarship",
                         "research_program", "lab_request",
                         "excellence_program", "program"}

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
    """Ligne CSV scorée → ligne `opportunity` (kind corrigé prioritaire).

    Un run sans LLM (--backend none) laisse `score` vide → NULL en base, jamais
    un faux 0 (les offres écartées par les règles, elles, portent un vrai 0).
    """
    original = (row.get("kind") or "").strip()
    corrected = (row.get("kind_corrigé") or row.get("kind_corrige") or "").strip()
    kind_raw = original if original in NON_CORRECTABLE_KINDS else (corrected or original)
    kind = KIND_ALIASES.get(kind_raw, kind_raw) or "internship"
    title = decode_entities((row.get("title") or "").strip())
    company = decode_entities((row.get("company") or "").strip())
    location = decode_entities((row.get("location") or "").strip())
    flags = (row.get("rule_flags") or "").strip()
    raw_score = str(row.get("score") or "").strip()
    source = (row.get("source") or "").strip()
    url = (row.get("url") or "").strip() or None
    return {
        # L'identifiant d'annonce entre dans l'empreinte d'une page carrière (dedupe.offer_hash).
        "dedupe_hash": offer_hash(title, company, location, source, url),
        "space": SPACE_BY_KIND.get(kind, "program"),
        "kind": kind,
        "title": title,
        "company": company,
        "location": location,
        "remote": (row.get("remote") or "").strip().lower() == "true",
        "url": url,
        "description": (row.get("description") or "").strip() or None,
        "salary_min": _int_or_none(row.get("salary_min")),
        "salary_max": _int_or_none(row.get("salary_max")),
        "currency": (row.get("currency") or "").strip() or None,
        "source": source,
        "posted_at": (row.get("posted_at") or "").strip() or None,
        "deadline": (row.get("deadline") or "").strip() or None,
        # Fenêtre d'événement — colonnes dédiées (migration 010), jamais déduites.
        "starts_at": (row.get("starts_at") or "").strip() or None,
        "ends_at": (row.get("ends_at") or "").strip() or None,
        "score": max(0, min(100, int(float(raw_score)))) if raw_score else None,
        "score_reason": (row.get("reason") or "").strip() or None,
        "score_version": (row.get("score_version") or "").strip() or None,
        "rule_action": (row.get("rule_action") or "").strip() or None,
        "rule_flags": flags.split(";") if flags else [],
    }


def rank_readings(payloads: list[dict], ranker: ranking.Ranker) -> None:
    """Chaque note du CSV est une note d'INTÉRÊT : elle part avec sa correction par la
    faisabilité du compte (scoring/ranking.py). Une offre sans note reste sans note."""
    for payload in payloads:
        if payload["score"] is not None:
            payload.update(ranker.reading(payload["score"], payload["score_reason"], payload))


def _read_meta_file(path: Path) -> dict:
    """Lit un `.meta.json` (erreurs de scrape, coût LLM…), tolérant."""
    try:
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _read_meta(csv_path: Path) -> dict:
    """Méta accolée à un CSV : `xxx.csv` → `xxx.meta.json`."""
    return _read_meta_file(csv_path.with_suffix(".meta.json"))


def main() -> None:
    ap = argparse.ArgumentParser(description="Ingestion du CSV scoré dans Supabase (Étape 3).")
    ap.add_argument("csv", nargs="?", help="CSV scoré (défaut : dernier output/scored_*.csv)")
    ap.add_argument("--dry-run", action="store_true", help="mapping seul, aucune écriture")
    ap.add_argument("--trigger", default="manual", choices=["manual", "cron"],
                    help="origine du run, journalisée dans scrape_run")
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

    scored_count = sum(
        1 for p in payloads if p["rule_action"] != "drop" and p["score"] is not None
    )
    unscored_count = sum(
        1 for p in payloads if p["rule_action"] != "drop" and p["score"] is None
    )
    per_space = Counter(p["space"] for p in payloads)

    print("=" * 64)
    print(f"Kairo ingestion — run {started:%Y-%m-%d %H:%M} UTC")
    print(f"Entrée : {in_path.name}  ({len(rows)} lignes"
          + (f", {dupes} doublon(s) de hash ignoré(s)" if dupes else "") + ")")
    print("=" * 64)

    if args.dry_run:
        print("\n--dry-run : aucune écriture. Aperçu du mapping :")
        for p in payloads[:3]:
            score_label = "—" if p["score"] is None else str(p["score"])
            print(f"  {score_label:>3}  {p['space']:<10}  {p['kind']:<18}  {p['title'][:48]}")
    else:
        client = db.get_client()

        profile_state = db.upsert_profile(client, load_profile())
        print(f"\n▸ profile : {profile_state}")

        rank_readings(payloads, ranking.load(client, personal.user_of(client)))

        print(f"▸ opportunity : upsert de {len(payloads)} offres…")
        report = db.upsert_opportunities(client, payloads)
        # Le plafond de candidatures qu'une annonce énonce (« a maximum of 2 applications ») :
        # un fait du catalogue, écrit avec sa citation (migration 111). N'arrête jamais le run.
        apply_limits.sync(client, payloads)
        # Le délai de recandidature qu'une annonce énonce (« reapply after 6 months »), ou sa
        # règle de saison : écrit avec sa citation (migration 151). N'arrête jamais le run.
        reapply_delays.sync(client, payloads)

        # L'alerte e-mail ne part plus d'ici : le résumé du jour (`alerts.py`, passe `digest`
        # de cron.py, 08:15 UTC) part APRÈS le recalcul du classement (doublons du jour élus,
        # notes corrigées) et reporte son compte dans ce run (`scrape_run.alerts_sent`).

        # Quasi-doublons (même titre + société + VILLE, URL différente) : l'ingestion
        # ne fait qu'un DRY-RUN — elle journalise ce qui fusionnerait mais ne
        # supprime JAMAIS rien d'elle-même (audit : une fusion automatique avait
        # effacé des postes distincts). La fusion effective est un acte explicite :
        # `uv run python dedupe_cleanup.py --apply`.
        try:
            dd = db.collapse_fuzzy_duplicates(client, dry_run=True)
            if dd.merged:
                print(f"▸ doublons : {dd.merged} variante(s) fusionnable(s) sur "
                      f"{dd.groups} groupe(s) — aucune suppression automatique "
                      "(dedupe_cleanup.py --apply pour exécuter)")
                for e in dd.examples[:5]:
                    print(f"    · {e}")
        except Exception as exc:  # noqa: BLE001 — le dédoublonnage ne fait pas échouer le run
            print(f"▸ doublons : ignoré ({type(exc).__name__}: {exc})")

        # Nettoyage : un événement (hackathon/conférence) TERMINÉ depuis plus de
        # 7 jours — d'après ends_at, sinon starts_at ; JAMAIS deadline, qui reste
        # NULL pour un événement (l'ancien `deadline < now` ne matchait donc
        # jamais) — sort de l'inbox, sauf s'il est suivi au kanban.
        try:
            cutoff = (started - timedelta(days=7)).date().isoformat()
            stale_ids = [r["id"] for r in db.fetch_expired_events(client, cutoff)]
            db.delete_opportunities(client, stale_ids)
            if stale_ids:
                print(f"▸ nettoyage : {len(stale_ids)} événement(s) terminé(s) retiré(s)")
        except Exception as exc:  # noqa: BLE001 — le ménage ne fait pas échouer le run
            print(f"▸ nettoyage : ignoré ({type(exc).__name__}: {exc})")

        # Métas produites par run.py / score.py : incidents et coût → scrape_run.
        score_meta = _read_meta(in_path)
        opp_metas = sorted(OUTPUT_DIR.glob("opportunities_*.meta.json"))
        run_meta = _read_meta_file(opp_metas[-1]) if opp_metas else {}
        all_errors = (
            run_meta.get("errors", [])
            + score_meta.get("llm_errors", [])
            + report.errors
        )[:30]

        finished = datetime.now(UTC)
        run_id = db.insert_scrape_run(client, {
            "started_at": started.isoformat(),
            "finished_at": finished.isoformat(),
            "trigger": args.trigger,
            "new_count": report.inserted,
            "scored_count": scored_count,
            "alerts_sent": 0,
            "cost_usd": float(score_meta.get("cost_usd") or 0),
            "source_metrics": run_meta.get("source_metrics") or {},
            "errors": all_errors,
        })

        print(f"▸ scrape_run : {run_id}")

        # Registre des sources : la santé de chaque board d'après ce scan, puis les offres
        # ajoutées à la main que le catalogue vient de rejoindre — comptées seulement, sauf
        # KAIRO_RECONCILE_APPLY=1 (migrations 095-097 ; une passe dont la table manque est
        # sautée, jamais le run).
        registry_jobs.after_scan(
            client, (run_meta.get("source_metrics") or {}).get("boards") or {}
        )
        remembered = registry_jobs.remember(client, run_meta.get("dropped") or {})
        if remembered:
            print(f"▸ annonces lues puis écartées, retenues : {remembered}")
        # Garde-fou : une firme de tête sans aucun stage de sa page carrière et dont la source
        # n'est plus lue (ou n'existe pas) se dit ici et dans Réglages (propriétaire).
        found = coverage_guard.check(client)
        if found is not None:
            try:
                coverage_guard.record(client, run_id, run_meta.get("source_metrics") or {}, found)
            except Exception as exc:  # noqa: BLE001 — le rapport n'arrête jamais le run
                print(f"▸ couverture : rapport non écrit ({type(exc).__name__}: {exc})")
            stale = sum(gap["kind"] == "stale" for gap in found["gaps"])
            print(f"▸ couverture des firmes de tête : {stale} source(s) en panne, "
                  f"{len(found['gaps']) - stale} firme(s) non couverte(s)")
            for line in coverage_guard.describe(found):
                print(line)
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

    # Compté ICI : après la correction par la faisabilité, ce sont les notes écrites en base.
    buckets: Counter[str] = Counter()
    for p in payloads:
        if p["score"] is not None:
            buckets[next(label for floor, label in SCORE_BUCKETS if p["score"] >= floor)] += 1
    print("\nPar palier de score :")
    total = max(1, len(payloads))
    for _, label in SCORE_BUCKETS:
        n = buckets.get(label, 0)
        print(f"  {label:>6} : {n:>4}  {'█' * round(n / total * 40)}")
    print(f"\ndont scorées LLM (non écartées par les règles) : {scored_count}")
    if unscored_count:
        print(
            "⚠ sans score (quota ou backend 'none' — rattrapage futur) : "
            f"{unscored_count}"
        )

    elapsed = (datetime.now(UTC) - started).total_seconds()
    print("\n" + "=" * 64)
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 64)


if __name__ == "__main__":
    main()
