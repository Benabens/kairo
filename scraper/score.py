"""Scoring des offres (Étape 2) : règles → LLM → CSV trié.

    uv run python score.py                 # dernier CSV de output/, backend auto
    uv run python score.py output/xxx.csv  # CSV précis
    uv run python score.py --backend mock  # force le fallback déterministe
    uv run python score.py --backend claude-cli   # Claude Code local (gratuit)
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

Pas de Supabase, pas d'alerte, pas de cron : juste régler/valider le scoring.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

import yaml

from scoring import llm, rules

ROOT = Path(__file__).resolve().parent
OUTPUT_DIR = ROOT / "output"
PROFILE_PATH = ROOT / "profile.yaml"

# Colonnes ajoutées au CSV de sortie (après les colonnes Étape 1).
EXTRA_COLUMNS = ["score", "reason", "kind_corrigé", "rule_action", "rule_flags"]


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


def main() -> None:
    ap = argparse.ArgumentParser(description="Scoring règles + LLM (Étape 2).")
    ap.add_argument("csv", nargs="?", help="CSV d'entrée (défaut : dernier output/)")
    ap.add_argument("--backend", default="auto",
                    choices=["auto", "sdk", "claude-cli", "mock", "none"])
    ap.add_argument("--on-llm-failure", default="mock", choices=["mock", "none"],
                    help="si le backend LLM échoue : scores heuristiques (mock, "
                         "défaut local) ou lots laissés sans score (none, CI)")
    ap.add_argument("--model", default=llm.DEFAULT_MODEL)
    ap.add_argument("--batch-size", type=int, default=20)
    ap.add_argument("--limit", type=int, default=0, help="ne scorer que N offres (test)")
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

    if args.backend == "none":
        client, notes = None, [
            "Backend 'none' : règles seules — les offres retenues partent SANS "
            "score (aucun score inventé ; un run LLM ultérieur les notera)."
        ]
    else:
        client, notes = llm.resolve_client(args.backend, args.model, args.on_llm_failure)

    # Les réglages édités dans l'app (table profile) priment sur profile.yaml —
    # sans Supabase accessible (local pur), le YAML seul fait foi.
    try:
        import db as _db

        profile = _db.merge_profile_from_db(_db.get_client(), profile)
        notes.append("Profil : réglages de l'app (table profile) fusionnés sur le YAML.")
    except Exception:  # noqa: BLE001 — pas de Supabase → YAML seul, silencieux
        pass

    print("=" * 68)
    print(f"Vigie scoring — run {started:%Y-%m-%d %H:%M}")
    print(f"Entrée : {in_path.name}  ({len(rows)} offres)")
    print(f"Backend LLM : {'aucun (règles seules)' if client is None else client.mode}"
          f"  ·  modèle {args.model}")
    for n in notes:
        print(f"  · {n}")
    print("=" * 68)

    # --- 1) Règles ------------------------------------------------------------
    to_score: list[dict] = []
    to_score_flags: list[list[str]] = []
    dropped: list[dict] = []
    drop_reasons: Counter[str] = Counter()
    suspect_flags: Counter[str] = Counter()

    for row in rows:
        res = rules.apply_rules(row, profile)
        row["rule_action"] = res.action
        row["rule_flags"] = ";".join(res.flags)
        if res.dropped:
            row["score"] = 0
            row["reason"] = "[écarté par règles] " + "; ".join(res.reasons)
            row["kind_corrigé"] = row.get("kind", "")
            dropped.append(row)
            for fl in res.flags:
                drop_reasons[fl] += 1
        else:
            to_score.append(row)
            to_score_flags.append(res.flags)
            for fl in res.flags:
                suspect_flags[fl] += 1

    # --- 2) Scoring LLM par lots ---------------------------------------------
    if client is None:
        print(f"\n▸ Scoring LLM désactivé : {len(to_score)} offres retenues sans score.")
        for row in to_score:
            row["score"] = ""
            row["reason"] = ""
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
                row["score"] = sc.score
                row["reason"] = sc.reason
                row["kind_corrigé"] = sc.kind

    # --- 3) CSV trié (score vide = après les scorés, avant les écartés) ------
    def _sort_key(r: dict) -> tuple:
        raw = str(r["score"]).strip()
        return (r["rule_action"] == "drop", raw == "", -int(raw or 0))

    all_rows = to_score + dropped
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
        "scored": len(to_score) if client else 0,
        "llm_errors": (client.stats.errors if client else [])[:20],
    }
    out_path.with_suffix(".meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # --- 4) Compte-rendu ------------------------------------------------------
    print("\n" + "-" * 68)
    print(f"Entrées               : {len(rows)}")
    print(f"Écartées (règles)     : {len(dropped)}"
          + (f"   [{', '.join(f'{k}×{v}' for k, v in drop_reasons.most_common())}]"
             if dropped else ""))
    print(f"Retenues (→ LLM)      : {len(to_score)}"
          + (f"   dont suspects [{', '.join(f'{k}×{v}' for k, v in suspect_flags.most_common())}]"
             if suspect_flags else ""))

    if client is None:
        print("Scorées               : 0  ⚠ backend 'none' — offres retenues SANS score")
        print("Coût LLM              : $0.0000  (aucun appel)")
    else:
        st = client.stats
        scored_rows = sorted(to_score, key=lambda r: -int(r["score"]))
        buckets = Counter()
        for r in to_score:
            s = int(r["score"])
            buckets[min(s // 20, 4)] += 1
        labels = {0: "0-19", 1: "20-39", 2: "40-59", 3: "60-79", 4: "80-100"}
        threshold = int(profile.get("alert_threshold", 70))
        n_alert = sum(1 for r in to_score if int(r["score"]) >= threshold)

        print(f"Scorées               : {len(to_score)} "
              f"({st.real_batches} lot(s) LLM réel(s), {st.mock_batches} lot(s) mock)")
        if st.skipped_batches:
            print(f"  ⚠ {st.skipped_batches} lot(s) laissés SANS score (--on-llm-failure none) "
                  "— rattrapage via rescore.py")

        if st.real_batches:
            print(f"Coût LLM              : ${st.cost_usd:.4f}  "
                  f"({st.calls} appel(s), {st.input_tokens}+{st.output_tokens} tokens)")
        else:
            print("Coût LLM              : $0.0000  (mode mock, aucun appel réseau)")
        if st.mock_batches and st.real_batches == 0:
            print("  ⚠ LLM indisponible → scores calculés par HEURISTIQUE (mock). "
                  "Fournis une clé/API ou lance --backend claude-cli pour des scores réels.")
        elif st.mock_batches:
            print(f"  ⚠ {st.mock_batches} lot(s) sont retombés en mock (échecs LLM).")
        if st.errors:
            uniq = Counter(st.errors)
            print("  Incidents LLM : " + " | ".join(f"{m} ×{n}" for m, n in uniq.most_common(3)))

        print("\nRépartition des scores (offres scorées) :")
        for k in sorted(labels):
            n = buckets.get(k, 0)
            bar = "█" * round(n / max(1, len(to_score)) * 40)
            print(f"  {labels[k]:>7} : {n:>3}  {bar}")
        print(f"  ≥ seuil alerte ({threshold}) : {n_alert}")

        print("\n" + "=" * 68)
        print(f"TOP {min(20, len(scored_rows))} offres scorées")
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
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 68)


if __name__ == "__main__":
    main()
