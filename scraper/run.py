"""Point d'entrée du scraper (Étape 1).

Lance toutes les sources, dédoublonne (URL + hash titre/société/lieu), écrit un
CSV horodaté dans `scraper/output/`, et imprime un compte-rendu (nb par source,
nb après dédoublonnage, erreurs).

    cd scraper && uv run python run.py

Pas de base de données, pas de scoring, pas d'alertes : c'est une passe de
validation de la QUALITÉ des données brutes.
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

import yaml

from dedupe import content_hash, fuzzy_key, norm, variant_note
from sources.base import RawOpportunity, Source
from sources.confs_tech import ConfsTechSource
from sources.devpost import DevpostSource
from sources.jobspy_source import JobSpySource
from sources.mlh import MLHSource
from sources.programs import ProgramsSource

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "config.yaml"
OUTPUT_DIR = ROOT / "output"


def load_config() -> dict:
    with CONFIG_PATH.open(encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


# Un même événement remonte parfois via deux sources (SpartaHack sur MLH ET
# Devpost) avec des company/url différentes : pour ces kinds, le titre normalisé
# suffit à dédoublonner (l'ordre des sources décide qui est gardé — MLH d'abord).
_EVENT_KINDS = frozenset({"hackathon", "conference"})


def dedupe(items: list[RawOpportunity]) -> tuple[list[RawOpportunity], int]:
    """Retire les doublons par URL, par hash (titre+société+lieu) et, pour les
    événements, par titre normalisé inter-sources."""
    seen_urls: set[str] = set()
    seen_hashes: set[str] = set()
    seen_events: set[tuple[str, str]] = set()
    kept: list[RawOpportunity] = []
    removed = 0
    for o in items:
        url_key = o.url.strip().lower() if o.url else ""
        h = content_hash(o.title, o.company, o.location)
        event_key = (o.kind, norm(o.title)) if o.kind in _EVENT_KINDS else None
        if (
            (url_key and url_key in seen_urls)
            or h in seen_hashes
            or (event_key and event_key in seen_events)
        ):
            removed += 1
            continue
        if url_key:
            seen_urls.add(url_key)
        seen_hashes.add(h)
        if event_key:
            seen_events.add(event_key)
        kept.append(o)

    # 2e passe : quasi-doublons (même titre + société, lieux/URLs différents —
    # ex. une offre publiée à Paris ET London). On garde la description la plus
    # complète et on trace les lieux fusionnés ; réduit aussi le volume LLM.
    kept, fuzzy_removed = _collapse_fuzzy(kept)
    return kept, removed + fuzzy_removed


def _collapse_fuzzy(items: list[RawOpportunity]) -> tuple[list[RawOpportunity], int]:
    groups: dict[tuple[str, str], list[RawOpportunity]] = {}
    order: list[tuple[str, str]] = []
    for o in items:
        k = fuzzy_key(o.title, o.company)
        if k not in groups:
            groups[k] = []
            order.append(k)
        groups[k].append(o)

    kept: list[RawOpportunity] = []
    removed = 0
    for k in order:
        members = groups[k]
        if len(members) == 1:
            kept.append(members[0])
            continue
        # Sans score à ce stade : on garde la description la plus complète
        # (puis présence d'une deadline) comme meilleure occurrence.
        winner = max(members, key=lambda o: (len(o.description or ""), o.deadline is not None))
        others = [m for m in members if m is not winner]
        removed += len(others)
        locs = sorted(
            {m.location.strip() for m in others if m.location}
            - {(winner.location or "").strip()}
        )
        if locs:
            winner.description = variant_note(winner.description, locs)
        kept.append(winner)
    return kept, removed


def write_csv(items: list[RawOpportunity], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    columns = RawOpportunity.csv_columns()
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        for o in items:
            writer.writerow({c: getattr(o, c) for c in columns})


def main() -> None:
    started = datetime.now()
    config = load_config()

    n_queries = len(config.get("queries", []))
    n_locations = len(config.get("locations", []))
    sites = config.get("sites", [])
    print("=" * 64)
    print(f"Vigie scraper — run {started:%Y-%m-%d %H:%M}")
    print(
        f"Config : {n_queries} requêtes × {n_locations} localisations × "
        f"{len(sites)} sites ({', '.join(sites)})"
    )
    print(f"         results_wanted={config.get('results_wanted')} · "
          f"hours_old={config.get('hours_old')}")
    print("=" * 64)

    sources: list[Source] = [
        JobSpySource(config),
        MLHSource(),
        DevpostSource(),
        ConfsTechSource(),
        ProgramsSource(),
    ]

    raw: list[RawOpportunity] = []
    errors: list[str] = []
    for source in sources:
        print(f"\n▸ Source « {source.name} »")
        try:
            items = source.fetch()
        except Exception as exc:  # noqa: BLE001 — ceinture : une source qui viole
            # son contrat (exception non capturée) ne tue pas le run quotidien.
            source.errors.append(f"{source.name} — {type(exc).__name__}: {exc}")
            items = []
        raw.extend(items)
        errors.extend(source.errors)

    # --- Compte-rendu ---
    per_source = Counter(o.source for o in raw)
    per_kind = Counter(o.kind for o in raw)

    print("\n" + "-" * 64)
    print("Par source (avant dédoublonnage) :")
    for site in sorted(set(sites) | set(per_source)):
        n = per_source.get(site, 0)
        flag = "  ⚠ 0 résultat (bloqué / rate-limited ?)" if n == 0 else ""
        print(f"  {site:<12} : {n:>4}{flag}")
    print(f"  {'TOTAL brut':<12} : {len(raw):>4}")
    print("\nPar type : " + ", ".join(f"{k}={v}" for k, v in per_kind.items()))

    deduped, removed = dedupe(raw)
    print(f"\nAprès dédoublonnage : {len(deduped)}  ({removed} doublon(s) retiré(s))")

    if errors:
        by_msg = Counter(errors)
        print(f"\nIncidents ({len(errors)} — {len(by_msg)} distinct(s)) :")
        for msg, n in by_msg.most_common(25):
            print(f"  · {msg}" + (f"  (×{n})" if n > 1 else ""))
        if len(by_msg) > 25:
            print(f"  … et {len(by_msg) - 25} type(s) de plus")
    else:
        print("\nIncidents : aucun")

    stamp = started.strftime("%Y%m%d_%H%M")
    out_path = OUTPUT_DIR / f"opportunities_{stamp}.csv"
    write_csv(deduped, out_path)

    # Méta pour l'ingestion : les incidents de scrape finissent dans
    # scrape_run.errors (visibles dans l'UI), le détail par source aussi.
    meta = {
        "errors": errors[:50],
        "per_source": dict(per_source),
        "raw_total": len(raw),
        "kept": len(deduped),
    }
    out_path.with_suffix(".meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    elapsed = (datetime.now() - started).total_seconds()
    rel = out_path.relative_to(ROOT.parent) if ROOT.parent in out_path.parents else out_path
    print("\n" + "=" * 64)
    print(f"CSV écrit : {rel}  ({len(deduped)} lignes)")
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 64)


if __name__ == "__main__":
    main()
