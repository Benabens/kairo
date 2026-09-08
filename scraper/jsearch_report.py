"""Décision après sept runs du pilote JSearch, à partir de scrape_run.

    uv run python jsearch_report.py
"""

from __future__ import annotations

import db

MIN_RUNS = 7
MIN_LIFT_PCT = 10.0
MIN_FRESHNESS_DELTA_PP = 15.0


def evaluate(metrics: list[dict]) -> dict[str, float | int | str]:
    runs = metrics[:MIN_RUNS]
    total_base = sum(int(m.get("base_kept") or 0) for m in runs)
    total_unique = sum(int(m.get("unique_increment") or 0) for m in runs)
    total_raw = sum(int(m.get("raw") or 0) for m in runs)
    total_queries = sum(int(m.get("queries") or 0) for m in runs)
    base_dated = sum(int(m.get("base_dated") or 0) for m in runs)
    base_fresh = sum(int(m.get("base_fresh_3d") or 0) for m in runs)
    unique_dated = sum(int(m.get("unique_dated") or 0) for m in runs)
    unique_fresh = sum(int(m.get("unique_fresh_3d") or 0) for m in runs)
    lift_pct = total_unique / max(1, total_base) * 100
    base_fresh_pct = base_fresh / max(1, base_dated) * 100
    unique_fresh_pct = unique_fresh / max(1, unique_dated) * 100
    freshness_delta = unique_fresh_pct - base_fresh_pct

    if len(runs) < MIN_RUNS:
        decision = "continuer le test"
    elif lift_pct >= MIN_LIFT_PCT or freshness_delta >= MIN_FRESHNESS_DELTA_PP:
        decision = "garder JSearch"
    else:
        decision = "ne pas payer JSearch"
    return {
        "runs": len(runs),
        "queries": total_queries,
        "raw": total_raw,
        "unique": total_unique,
        "lift_pct": round(lift_pct, 2),
        "base_fresh_pct": round(base_fresh_pct, 2),
        "jsearch_fresh_pct": round(unique_fresh_pct, 2),
        "freshness_delta_pp": round(freshness_delta, 2),
        "decision": decision,
    }


def main() -> None:
    client = db.get_client()
    rows = (
        client.table("scrape_run")
        .select("started_at,source_metrics")
        .order("started_at", desc=True)
        .limit(30)
        .execute()
        .data
    )
    metrics = [
        row["source_metrics"]["jsearch"]
        for row in rows
        if (row.get("source_metrics") or {}).get("jsearch", {}).get("status")
        in {"ok", "partial"}
        and int(row["source_metrics"]["jsearch"].get("queries") or 0) > 0
    ]
    report = evaluate(metrics)
    print("=" * 64)
    print(f"Pilote JSearch — {report['runs']}/{MIN_RUNS} run(s) mesuré(s)")
    print(f"Requêtes API          : {report['queries']}")
    print(f"Résultats bruts       : {report['raw']}")
    print(f"Nouveautés nettes     : {report['unique']}")
    print(f"Gain après dédoublon. : {report['lift_pct']:.2f}%")
    print(
        "Fraîcheur ≤3 jours   : "
        f"JSearch {report['jsearch_fresh_pct']:.2f}% vs base {report['base_fresh_pct']:.2f}% "
        f"({report['freshness_delta_pp']:+.2f} points)"
    )
    print(f"Décision              : {str(report['decision']).upper()}")
    print("=" * 64)


if __name__ == "__main__":
    main()
