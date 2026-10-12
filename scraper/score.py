"""Scoring des offres (Étape 2) : règles → LLM → CSV trié.

    uv run python score.py                 # dernier CSV de output/, backend auto
    uv run python score.py output/xxx.csv  # CSV précis
    uv run python score.py --backend mock  # force le fallback déterministe
    uv run python score.py --backend claude-cli   # Claude Code local (gratuit) —
                                           # défaut si KAIRO_LLM_BACKEND=claude-cli
    uv run python score.py --backend none  # règles seules, AUCUN score LLM
                                           # (CI sans clé : offres ingérées avec
                                           # score vide, jamais de score inventé)

Pipeline :
1. lit le dernier `output/opportunities_*.csv` (Étape 1) ;
2. **pré-filtre à règles** (gratuit) : écarte le bruit géo + métiers hors-sujet,
   marque « suspects » les incohérences — réduit le volume envoyé au LLM ;
3. **scoring LLM** par lots (~20), score 0-100 + raison FR + `kind_corrigé` ;
4. écrit `output/scored_YYYYMMDD_HHMM.csv` (colonnes Étape 1 + score, reason,
   kind_corrigé, rule_action, rule_flags), trié par score décroissant ;
5. imprime un compte-rendu (entrées, après règles, scoré, coût LLM, répartition).

Si Supabase est accessible, les scores déjà présents sont réutilisés par hash
ou URL : seuls les résultats réellement nouveaux consomment un appel LLM.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
from collections import Counter
from datetime import datetime
from pathlib import Path

import yaml
from dotenv import load_dotenv

from dedupe import offer_hash
from ingest import SPACE_BY_KIND
from scoring import llm, ranking, routing, rules
from scoring.version import score_versions, still_valid_versions

ROOT = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT / "output"
PROFILE_PATH = ROOT / "profile.yaml"

# Colonnes ajoutées au CSV de sortie (après les colonnes Étape 1).
EXTRA_COLUMNS = [
    "score",
    "reason",
    "score_version",
    "kind_corrigé",
    "rule_action",
    "rule_flags",
]


def latest_input_csv() -> Path | None:
    candidates = sorted(OUTPUT_DIR.glob("opportunities_*.csv"))
    return candidates[-1] if candidates else None


def load_profile() -> dict:
    with PROFILE_PATH.open(encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def read_rows(path: Path) -> list[dict]:
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(rows: list[dict], base_columns: list[str], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    columns = base_columns + EXTRA_COLUMNS
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def _trunc(s: str, n: int) -> str:
    s = (s or "").replace("\n", " ").strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def _print_table(rows: list[dict]) -> None:
    for r in rows:
        print(
            f"  {r['score']:>3}  {r['kind_corrigé']:<10}  "
            f"{_trunc(r['title'], 42):<42}  {_trunc(r['company'], 20):<20}  "
            f"{_trunc(r['location'], 22):<22}"
        )
        print(f"       ↳ {_trunc(r['reason'], 96)}")


def _identity(row: dict) -> tuple[str, str | None]:
    """L'empreinte et l'adresse sous lesquelles l'ingestion écrira cette offre."""
    url = str(row.get("url") or "").strip() or None
    dedupe_hash = offer_hash(
        str(row.get("title") or "").strip(),
        str(row.get("company") or "").strip(),
        str(row.get("location") or "").strip(),
        str(row.get("source") or "").strip(),
        url,
    )
    return dedupe_hash, url


def reuse_existing_scores(
    rows_with_flags: list[tuple[dict, list[str]]],
    by_hash: dict[str, dict],
    by_url: dict[str, dict],
) -> tuple[list[dict], list[dict], list[list[str]]]:
    """Sépare les scores connus des offres qui doivent réellement passer au LLM."""
    reused: list[dict] = []
    to_score: list[dict] = []
    to_score_flags: list[list[str]] = []
    for row, flags in rows_with_flags:
        dedupe_hash, url = _identity(row)
        existing = by_hash.get(dedupe_hash) or (by_url.get(url) if url else None)
        if existing is None:
            to_score.append(row)
            to_score_flags.append(flags)
            continue
        # La note réutilisée est la note d'INTÉRÊT : l'ingestion la corrige ensuite par la
        # faisabilité. Reprendre `score` (déjà corrigé) le pénaliserait deux fois.
        row["score"], reason = ranking.interest(existing)
        row["reason"] = reason or ""
        row["score_version"] = existing.get("score_version") or ""
        row["kind_corrigé"] = existing.get("kind") or row.get("kind", "")
        reused.append(row)
    return reused, to_score, to_score_flags


def cap_scoring_queue(
    rows: list[dict], flags: list[list[str]], limit: int
) -> tuple[list[dict], list[list[str]], list[dict]]:
    """Borne les nouveautés scorées maintenant ; le reste demeure ingérable en NULL."""
    if limit <= 0 or len(rows) <= limit:
        return rows, flags, []
    deferred = rows[limit:]
    for row in deferred:
        row["score"] = ""
        row["reason"] = ""
        row["score_version"] = ""
        row["kind_corrigé"] = ""
    return rows[:limit], flags[:limit], deferred


def reusable_versions(profile: dict, model: str, *, with_mock: bool) -> set[str]:
    """Versions des notes déjà en base que le scan du jour réutilise au lieu de renoter :
    celle du modèle en service ET celles des modèles dont les notes restent valables (un
    changement de modèle ne périme rien). `with_mock` : aussi les notes heuristiques."""
    accepted = set(score_versions(profile, model, "llm").values())
    for versions in still_valid_versions(profile, model, "llm").values():
        accepted |= versions
    if with_mock:
        accepted |= set(score_versions(profile, model, "mock").values())
    return accepted


def main() -> None:
    # `.env` d'abord : KAIRO_LLM_BACKEND / KAIRO_LLM_MODEL y vivent en local.
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Scoring règles + LLM (Étape 2).")
    ap.add_argument("csv", nargs="?", help="CSV d'entrée (défaut : dernier output/)")
    ap.add_argument("--backend", default=None, choices=["mock", "none"],
                    help="mock (tests) ou none (règles seules, CI sans LLM) ; sinon le backend "
                         "découle de l'utilisateur (scoring/routing.py)")
    ap.add_argument("--on-llm-failure", default="mock", choices=["mock", "none"],
                    help="si le backend LLM échoue : scores heuristiques (mock, "
                         "défaut local) ou lots laissés sans score (none, CI)")
    ap.add_argument("--model", default=llm.default_model())
    ap.add_argument("--batch-size", type=int, default=20)
    ap.add_argument("--limit", type=int, default=0, help="ne scorer que N offres (test)")
    ap.add_argument(
        "--rescore-all",
        action="store_true",
        help="ignore les scores Supabase et rescore tout (changement de stratégie/modèle)",
    )
    ap.add_argument(
        "--max-new-scores",
        type=int,
        default=int(os.environ.get("KAIRO_MAX_NEW_SCORES") or 500),
        help="plafond de nouveautés envoyées au LLM par run (défaut : KAIRO_MAX_NEW_SCORES "
             "ou 500 ; 0 = illimité ; le surplus est différé sans perte)",
    )
    args = ap.parse_args()

    started = datetime.now()
    in_path = Path(args.csv) if args.csv else latest_input_csv()
    if not in_path or not in_path.exists():
        raise SystemExit("Aucun CSV d'entrée. Lance d'abord `uv run python run.py`.")

    profile = load_profile()
    rows = read_rows(in_path)
    base_columns = list(rows[0].keys()) if rows else []
    if args.limit:
        rows = rows[: args.limit]

    route = None
    if args.backend == "none":
        client, notes = None, [
            "Backend 'none' : règles seules — les offres retenues partent SANS "
            "score (aucun score inventé ; un run LLM ultérieur les notera)."
        ]
    else:
        route = routing.resolve_for_user(
            model=args.model, failure_mode=args.on_llm_failure, override=args.backend
        )
        client, notes = route.client, route.notes

    # Les réglages édités dans l'app (table profile) priment sur profile.yaml —
    # sans Supabase accessible (local pur), le YAML seul fait foi.
    db_client = None
    db_module = None
    try:
        import db as _db

        db_client = _db.get_client()
        db_module = _db
        profile = _db.merge_profile_from_db(db_client, profile)
        notes.append("Profil : réglages de l'app (table profile) fusionnés sur le YAML.")
    except (Exception, SystemExit):  # noqa: BLE001 — pas de Supabase → YAML seul
        pass

    # Versions PAR ESPACE (scoring/version.py) : le barème des postes salariés
    # peut changer sans rendre « stale » les stages et les programmes.
    real_score_versions = score_versions(profile, args.model, "llm")
    mock_score_versions = score_versions(profile, args.model, "mock")
    accepted_score_versions = reusable_versions(
        profile, args.model, with_mock=isinstance(client, llm.MockClient)
    )

    print("=" * 68)
    print(f"Kairo scoring — run {started:%Y-%m-%d %H:%M}")
    print(f"Entrée : {in_path.name}  ({len(rows)} offres)")
    print(f"Backend LLM : {'aucun (règles seules)' if client is None else client.mode}"
          f"  ·  modèle {args.model}")
    for n in notes:
        print(f"  · {n}")
    print("=" * 68)

    # --- 1) Règles ------------------------------------------------------------
    retained_with_flags: list[tuple[dict, list[str]]] = []
    dropped: list[dict] = []
    drop_reasons: Counter[str] = Counter()
    retained_signals: Counter[str] = Counter()

    for row in rows:
        res = rules.apply_rules(row, profile)
        row["rule_action"] = res.action
        row["rule_flags"] = ";".join(res.flags)
        if res.dropped:
            row["score"] = 0
            row["reason"] = "[écarté par règles] " + "; ".join(res.reasons)
            row["score_version"] = ""
            row["kind_corrigé"] = row.get("kind", "")
            dropped.append(row)
            for fl in res.flags:
                if fl != "company:priority":
                    drop_reasons[fl] += 1
        else:
            retained_with_flags.append((row, res.flags))
            for fl in res.flags:
                retained_signals[fl] += 1

    # --- 2) Mémoire de scoring ------------------------------------------------
    reused: list[dict] = []
    to_score = [row for row, _ in retained_with_flags]
    to_score_flags = [flags for _, flags in retained_with_flags]
    cache_note = "Mémoire de scoring : Supabase indisponible, aucune réutilisation."
    if db_client is not None and db_module is not None and not args.rescore_all:
        try:
            identities = [_identity(row) for row, _ in retained_with_flags]
            by_hash, by_url = db_module.fetch_scored_opportunities(
                db_client, identities, accepted_score_versions
            )
            reused, to_score, to_score_flags = reuse_existing_scores(
                retained_with_flags, by_hash, by_url
            )
            cache_note = f"Mémoire de scoring : {len(reused)} score(s) Supabase réutilisé(s)."
        except Exception as exc:  # noqa: BLE001 — cache indisponible → scoring normal
            cache_note = (
                "Mémoire de scoring indisponible "
                f"({type(exc).__name__}) → scoring normal de toutes les offres."
            )
    elif args.rescore_all:
        cache_note = "--rescore-all : mémoire Supabase ignorée volontairement."
    print(f"\n▸ {cache_note}")

    deferred: list[dict] = []
    if client is not None:
        to_score, to_score_flags, deferred = cap_scoring_queue(
            to_score, to_score_flags, args.max_new_scores
        )
        if deferred:
            print(
                f"▸ Quota LLM : {len(to_score)} nouveauté(s) maintenant, "
                f"{len(deferred)} différée(s) sans perte."
            )

    # --- 3) Scoring LLM des seules nouveautés --------------------------------
    if client is None:
        print(f"\n▸ Scoring LLM désactivé : {len(to_score)} nouveauté(s) sans score.")
        for row in to_score:
            row["score"] = ""
            row["reason"] = ""
            row["score_version"] = ""
            row["kind_corrigé"] = ""
    else:
        bs = max(1, args.batch_size)
        n_batches = (len(to_score) + bs - 1) // bs
        print(f"\n▸ Scoring LLM : {len(to_score)} offres en {n_batches} lot(s) de ≤{bs}…")
        for b in range(n_batches):
            batch = to_score[b * bs : (b + 1) * bs]
            flags = to_score_flags[b * bs : (b + 1) * bs]
            print(f"  lot {b + 1}/{n_batches} ({len(batch)} offres)…", flush=True)
            scored = client.score_batch(profile, batch, flags)
            for row, sc in zip(batch, scored, strict=True):
                if sc is None:
                    row["score"] = ""
                    row["reason"] = ""
                    row["score_version"] = ""
                    row["kind_corrigé"] = ""
                else:
                    row["score"] = sc.score
                    row["reason"] = sc.reason
                    space = SPACE_BY_KIND.get(sc.kind or row.get("kind") or "", "program")
                    row["score_version"] = (
                        mock_score_versions
                        if sc.reason.startswith("[heuristique]")
                        else real_score_versions
                    )[space]
                    row["kind_corrigé"] = sc.kind

    # --- 4) CSV trié (score vide = après les scorés, avant les écartés) ------
    def _sort_key(r: dict) -> tuple:
        raw = str(r["score"]).strip()
        return (r["rule_action"] == "drop", raw == "", -int(raw or 0))

    all_rows = reused + to_score + deferred + dropped
    all_rows.sort(key=_sort_key)
    stamp = started.strftime("%Y%m%d_%H%M")
    out_path = OUTPUT_DIR / f"scored_{stamp}.csv"
    write_csv(all_rows, base_columns, out_path)

    # Méta pour l'ingestion (coût, backend, incidents LLM) → scrape_run en base.
    meta = {
        "backend": "none" if client is None else client.mode,
        "cost_usd": round(client.stats.cost_usd, 4) if client else 0.0,
        "entries": len(rows),
        "dropped": len(dropped),
        "reused_scores": len(reused),
        "scored": sum(1 for row in to_score if str(row.get("score") or "").strip()),
        "deferred": len(deferred),
        "llm_errors": (client.stats.errors if client else [])[:20],
    }
    out_path.with_suffix(".meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # --- 5) Compte-rendu ------------------------------------------------------
    print("\n" + "-" * 68)
    print(f"Entrées               : {len(rows)}")
    print(f"Écartées (règles)     : {len(dropped)}"
          + (f"   [{', '.join(f'{k}×{v}' for k, v in drop_reasons.most_common())}]"
             if dropped else ""))
    retained_count = len(retained_with_flags)
    print(f"Retenues après règles : {retained_count}"
          + (f"   signaux [{', '.join(f'{k}×{v}' for k, v in retained_signals.most_common())}]"
             if retained_signals else ""))
    print(f"Déjà notées (réutil.) : {len(reused)}")
    print(f"Nouvelles détectées   : {len(to_score) + len(deferred)}")
    print(f"Envoyées au LLM       : {len(to_score)}")
    if deferred:
        print(f"Différées (quota)      : {len(deferred)}")

    if client is None:
        print("Scorées ce run        : 0  ⚠ backend 'none' — nouveautés SANS score")
        print("Coût LLM              : $0.0000  (aucun appel)")
    else:
        st = client.stats
        scored_rows = [
            row for row in reused + to_score if str(row.get("score") or "").strip()
        ]
        scored_rows.sort(key=lambda r: -int(r["score"]))
        buckets = Counter()
        for r in scored_rows:
            s = int(r["score"])
            buckets[min(s // 20, 4)] += 1
        labels = {0: "0-19", 1: "20-39", 2: "40-59", 3: "60-79", 4: "80-100"}
        threshold = int(profile.get("alert_threshold", 70))
        n_alert = sum(1 for r in scored_rows if int(r["score"]) >= threshold)
        newly_scored = sum(1 for r in to_score if str(r.get("score") or "").strip())

        print(f"Scorées ce run        : {newly_scored} "
              f"({st.real_batches} lot(s) LLM réel(s), {st.mock_batches} lot(s) mock)")
        if st.skipped_batches:
            print(f"  ⚠ {st.skipped_batches} lot(s) laissés SANS score (--on-llm-failure none) "
                  "— rattrapage via rescore.py")

        if st.real_batches:
            print(f"Coût LLM              : ${st.cost_usd:.4f}  "
                  f"({st.calls} appel(s), {st.input_tokens}+{st.output_tokens} tokens)")
        elif st.mock_batches:
            print("Coût LLM              : $0.0000  (mode mock, aucun appel réseau)")
        else:
            print("Coût LLM              : $0.0000  (aucun scoring LLM réussi)")
        if st.mock_batches and st.real_batches == 0:
            if args.backend == "mock":
                print("  · Mode mock demandé : scores heuristiques de test, aucun appel LLM.")
            else:
                print("  ⚠ LLM indisponible → scores calculés par HEURISTIQUE (mock). "
                      "Fournis une clé/API ou lance --backend claude-cli pour des scores réels.")
        elif st.mock_batches:
            print(f"  ⚠ {st.mock_batches} lot(s) sont retombés en mock (échecs LLM).")
        if st.errors:
            uniq = Counter(st.errors)
            print("  Incidents LLM : " + " | ".join(f"{m} ×{n}" for m, n in uniq.most_common(3)))

        print("\nRépartition des scores présents (nouveaux + réutilisés) :")
        for k in sorted(labels):
            n = buckets.get(k, 0)
            bar = "█" * round(n / max(1, len(scored_rows)) * 40)
            print(f"  {labels[k]:>7} : {n:>3}  {bar}")
        print(f"  ≥ seuil alerte ({threshold}) : {n_alert}")

        print("\n" + "=" * 68)
        print(f"TOP {min(20, len(scored_rows))} offres notées")
        print("=" * 68)
        _print_table(scored_rows[:20])

        if len(scored_rows) > 5:
            print("\n" + "=" * 68)
            print("5 offres à BAS score (contrôle du filtre)")
            print("=" * 68)
            _print_table(scored_rows[-5:])

    elapsed = (datetime.now() - started).total_seconds()
    print("\n" + "=" * 68)
    print(f"CSV écrit : {out_path.relative_to(ROOT.parent)}  ({len(all_rows)} lignes)")
    if route is not None:
        routing.record_usage_env(route, "score", items=len(to_score))  # sdk seulement
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 68)


if __name__ == "__main__":
    main()
