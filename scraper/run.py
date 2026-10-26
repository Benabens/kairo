"""Point d'entrée du scraper (Étape 1).

Lance toutes les sources, dédoublonne (URL + hash titre/société/lieu), écrit un
CSV horodaté dans `scraper/output/`, et imprime un compte-rendu (nb par source,
nb après dédoublonnage, erreurs).

    cd scraper && uv run python run.py
    cd scraper && uv run python run.py --only boards   # les pages carrières du registre seules
    cd scraper && uv run python run.py --only season   # la passe de la journée : les pages
                                                       # marquées `season`, les seules nouvelles

Pas de base de données, pas de scoring, pas d'alertes : c'est une passe de
validation de la QUALITÉ des données brutes.
"""

from __future__ import annotations

import argparse
import contextlib
import csv
import json
import os
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

import yaml
from dotenv import load_dotenv

from deadlines import fill_missing_deadlines
from dedupe import direct_posting, fuzzy_key, norm, offer_hash, variant_note
from sources import registry
from sources.ats import ATSBoardsSource
from sources.base import RawOpportunity, Source
from sources.boards.http import public_client
from sources.confs_tech import ConfsTechSource
from sources.devpost import DevpostSource
from sources.jobspy_source import JobSpySource
from sources.jsearch import JSearchSource
from sources.mlh import MLHSource
from sources.programs import ProgramsSource
from sources.research import ResearchProgramsSource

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


def _hash(o: RawOpportunity) -> str:
    """L'empreinte d'upsert de l'offre : la même que celle que l'ingestion écrira."""
    return offer_hash(o.title, o.company, o.location, o.source, o.url)


def _is_direct(o: RawOpportunity) -> bool:
    """Annonce d'une page carrière identifiée par son numéro : un ATS liste chaque poste une
    fois, deux annonces d'identifiants différents sont deux postes."""
    return direct_posting(o.source, o.url) is not None


def dedupe(items: list[RawOpportunity]) -> tuple[list[RawOpportunity], int]:
    """Retire les doublons par URL, par empreinte (titre+société+lieu, et l'identifiant
    d'annonce pour une page carrière) et, pour les événements, par titre normalisé
    inter-sources."""
    seen_urls: set[str] = set()
    seen_hashes: set[str] = set()
    seen_events: set[tuple[str, str]] = set()
    kept: list[RawOpportunity] = []
    removed = 0
    for o in items:
        url_key = o.url.strip().lower() if o.url else ""
        h = _hash(o)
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

    # 2e passe : quasi-doublons (même titre + société + VILLE, URLs ou libellés
    # de lieu différents — « Paris » / « Paris, France »). Deux villes = deux
    # postes, jamais fusionnés. On garde la description la plus complète.
    kept, fuzzy_removed = _collapse_fuzzy(kept)
    return kept, removed + fuzzy_removed


def dedupe_with_increment(
    items: list[RawOpportunity], source_prefix: str, today: date | None = None
) -> tuple[list[RawOpportunity], int, dict[str, int | float]]:
    """Dédoublonne et mesure le gain net d'une source ajoutée en dernier recours."""
    without_source = [o for o in items if not o.source.startswith(source_prefix)]
    base_deduped, _ = dedupe(without_source)
    deduped, removed = dedupe(items)
    raw_count = len(items) - len(without_source)
    unique_increment = max(0, len(deduped) - len(base_deduped))
    lift_pct = unique_increment / max(1, len(base_deduped)) * 100

    # Identifie les candidats JSearch absents de la base avec les mêmes clés que
    # le dédoublonnage commun, afin de comparer leur fraîcheur réelle.
    seen_urls = {o.url.strip().lower() for o in base_deduped if o.url}
    seen_hashes = {_hash(o) for o in base_deduped}
    seen_fuzzy = {fuzzy_key(o.title, o.company, o.location) for o in base_deduped}
    incremental: list[RawOpportunity] = []
    for item in (o for o in items if o.source.startswith(source_prefix)):
        url = item.url.strip().lower() if item.url else ""
        item_hash = _hash(item)
        item_fuzzy = fuzzy_key(item.title, item.company, item.location)
        if (url and url in seen_urls) or item_hash in seen_hashes or item_fuzzy in seen_fuzzy:
            continue
        incremental.append(item)
        if url:
            seen_urls.add(url)
        seen_hashes.add(item_hash)
        seen_fuzzy.add(item_fuzzy)

    reference_day = today or date.today()
    cutoff = reference_day - timedelta(days=3)

    def freshness(rows: list[RawOpportunity]) -> tuple[int, int, float]:
        dates: list[date] = []
        for row in rows:
            try:
                if row.posted_at:
                    dates.append(date.fromisoformat(row.posted_at[:10]))
            except ValueError:
                continue
        fresh = sum(posted >= cutoff for posted in dates)
        return len(dates), fresh, fresh / max(1, len(dates)) * 100

    base_dated, base_fresh, base_fresh_pct = freshness(base_deduped)
    unique_dated, unique_fresh, unique_fresh_pct = freshness(incremental)
    return deduped, removed, {
        "raw": raw_count,
        "base_kept": len(base_deduped),
        "unique_increment": unique_increment,
        "lift_pct": round(lift_pct, 2),
        "base_dated": base_dated,
        "base_fresh_3d": base_fresh,
        "base_fresh_3d_pct": round(base_fresh_pct, 2),
        "unique_dated": unique_dated,
        "unique_fresh_3d": unique_fresh,
        "unique_fresh_3d_pct": round(unique_fresh_pct, 2),
    }


def _collapse_fuzzy(items: list[RawOpportunity]) -> tuple[list[RawOpportunity], int]:
    groups: dict[tuple[str, str, str], list[RawOpportunity]] = {}
    order: list[tuple[str, str, str]] = []
    for o in items:
        k = fuzzy_key(o.title, o.company, o.location)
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
        # Une page carrière dans le groupe : ses annonces sont LA référence. Chacune reste
        # (deux identifiants = deux postes), telle quelle ; les reprises LinkedIn / Indeed
        # du même poste s'effacent devant elles.
        directs = [m for m in members if _is_direct(m)]
        if directs:
            # Le même numéro chez le même fournisseur, sur deux boards de l'entreprise : une
            # annonce. Deux numéros : deux postes.
            postings: dict[tuple[str, str] | None, RawOpportunity] = {}
            for m in directs:
                postings.setdefault(direct_posting(m.source, m.url), m)
            kept.extend(postings.values())
            removed += len(members) - len(postings)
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


def catalogue_client():
    """Client de LECTURE du catalogue, ou None sans base (essai local, tests).

    Le scan n'écrit rien en base (c'est le rôle d'`ingest.py`) : il y lit seulement les
    sources que les comptes ont fait ajouter au registre et les annonces déjà collectées."""
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_ROLE_KEY")):
        return None
    try:
        import db

        return db.get_client()
    except (Exception, SystemExit):  # noqa: BLE001 — sans base, le fichier du registre suffit
        return None


def boards_refresh_due(today: date | None = None) -> bool:
    """Le lundi (ou sur demande, `KAIRO_BOARDS_REFRESH=1`), les connecteurs relisent aussi
    les annonces déjà connues : un texte ou une date limite modifiés sont rattrapés."""
    if os.environ.get("KAIRO_BOARDS_REFRESH") == "1":
        return True
    return (today or date.today()).weekday() == 0


def only_new(offers: list[RawOpportunity], known: registry.Known) -> list[RawOpportunity]:
    """Passe « saison » : ce que le catalogue ne tient pas encore, ni par son adresse ni par
    son empreinte d'upsert (la même annonce sous une adresse écrite autrement)."""
    return [o for o in offers if o.url not in known.urls and _hash(o) not in known.hashes]


def all_down(board_stats: dict[str, dict]) -> bool:
    """Aucune des pages lues n'a répondu : une panne (réseau, relais de sortie), pas « rien
    de nouveau »."""
    return bool(board_stats) and all(board.get("error") for board in board_stats.values())


def tell_workflow(name: str, value: object) -> None:
    """Une sortie d'étape GitHub Actions (`steps.<id>.outputs.<name>`) ; rien hors d'un run."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(f"{name}={value}\n")


def write_csv(items: list[RawOpportunity], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    columns = RawOpportunity.csv_columns()
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        for o in items:
            writer.writerow({c: getattr(o, c) for c in columns})


def main() -> None:
    ap = argparse.ArgumentParser(description="Scan des sources (aucune écriture en base).")
    ap.add_argument(
        "--only", choices=["boards", "season"],
        help="boards : les pages carrières du registre seules (première collecte d'une "
             "source, sans LinkedIn / Indeed ni les événements) ; season : la passe de la "
             "journée — les pages marquées `season`, leurs listes et le détail des seules "
             "annonces nouvelles, rien d'écrit quand rien n'est nouveau",
    )
    ap.add_argument(
        "--source", action="append", metavar="ats:<fournisseur>:<slug>",
        help="avec --only boards : ces seules sources du registre (répétable) — la première "
             "collecte d'un board ajouté, sans relire les autres",
    )
    args = ap.parse_args()
    if args.source and args.only != "boards":
        ap.error("--source ne s'emploie qu'avec --only boards")

    started = datetime.now()
    load_dotenv(ROOT / ".env")
    config = load_config()

    n_queries = len(config.get("queries", []))
    n_locations = len(config.get("locations", []))
    sites = config.get("sites", [])
    print("=" * 64)
    print(f"Kairo scraper — run {started:%Y-%m-%d %H:%M}")
    print(
        f"Config : {n_queries} requêtes × {n_locations} localisations × "
        f"{len(sites)} sites ({', '.join(sites)})"
    )
    print(f"         results_wanted={config.get('results_wanted')} · "
          f"hours_old={config.get('hours_old')}")
    print("=" * 64)

    client = catalogue_client()
    targets = registry.targets(client)
    # Annonces déjà lues puis écartées (migration 171) : jamais redemandées, même le lundi.
    seen_dropped = registry.seen_urls(client)
    if args.source:
        unknown = set(args.source) - {target.source for target in targets}
        if unknown:
            raise SystemExit(f"Sources absentes du registre : {', '.join(sorted(unknown))}")
        targets = [target for target in targets if target.source in args.source]
    season = args.only == "season"
    seen = registry.Known()
    if season:
        # Jamais de relecture complète ici, même le lundi : c'est le scan quotidien qui la fait.
        targets = [target for target in targets if target.season]
        seen = registry.known_postings(client, [target.source for target in targets])
        known = set(seen.urls) | (seen_dropped or set())
    else:
        known = set() if boards_refresh_due() else registry.known_urls(client)
        known |= seen_dropped or set()
    print(f"Registre : {len(targets)} boards · {len(known)} annonce(s) déjà collectée(s) "
          "dont le détail n'est pas redemandé")
    # Le registre contient aussi des boards ajoutés par des comptes : les pages carrières
    # sont lues par le relais de sortie (HTTPS, hôtes publics seulement).
    relay = contextlib.ExitStack()
    boards = ATSBoardsSource(
        config,
        targets=targets,
        known_urls=known,
        http=relay.enter_context(public_client()),
        memory=seen_dropped is not None,
    )

    sources: list[Source] = [boards] if args.only else [
        boards,
        JobSpySource(config),
        # Après JobSpy : sa contribution nette se mesure contre ATS + JobSpy.
        JSearchSource(config),
        MLHSource(),
        DevpostSource(),
        ConfsTechSource(),
        ProgramsSource(),
        # Programmes de recherche d'été (research_programs.yaml) : une page par programme.
        ResearchProgramsSource(),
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
    relay.close()

    # --- Compte-rendu ---
    per_source = Counter(o.source for o in raw)
    per_kind = Counter(o.kind for o in raw)

    print("\n" + "-" * 64)
    print("Par source (avant dédoublonnage) :")
    # Une passe limitée aux pages carrières n'interroge pas les sites de la configuration.
    for site in sorted((set() if args.only else set(sites)) | set(per_source)):
        n = per_source.get(site, 0)
        flag = "  ⚠ 0 résultat (bloqué / rate-limited ?)" if n == 0 else ""
        print(f"  {site:<12} : {n:>4}{flag}")
    print(f"  {'TOTAL brut':<12} : {len(raw):>4}")
    print("\nPar type : " + ", ".join(f"{k}={v}" for k, v in per_kind.items()))

    board_stats = boards.stats.get("boards", {})
    if board_stats:
        asked = sum(int(b.get("requests") or 0) for b in board_stats.values())
        print(f"\nPages carrières : {len(board_stats)} boards · {asked} requête(s) polie(s) "
              "aux sites des entreprises (connecteurs)")
        for name, b in board_stats.items():
            if "listed" in b or b.get("error"):
                print(f"  {name:<46} listées={b.get('listed', '—'):>4} gardées={b['kept']:>4} "
                      f"connues={b.get('known', 0):>4} requêtes={b.get('requests', 0):>4} "
                      f"{b['seconds']:>6}s" + (f"  ⚠ {b['error'][:60]}" if b.get("error") else ""))

    deduped, removed, jsearch_contribution = dedupe_with_increment(raw, "jsearch:")
    print(f"\nAprès dédoublonnage : {len(deduped)}  ({removed} doublon(s) retiré(s))")
    if season:
        if all_down(board_stats):
            # Une veille qui ne lit plus rien doit se voir : le run échoue.
            for message in sorted(set(errors)):
                print(f"  · {message}")
            raise SystemExit("Passe saison : aucune page n'a répondu.")
        listed = len(deduped)
        deduped = only_new(deduped, seen)
        print(f"Passe saison : {len(deduped)} annonce(s) nouvelle(s) sur {listed} lue(s)")
        tell_workflow("new", len(deduped))
        if not deduped:
            # Rien de nouveau : ni CSV ni journal de scan. Les incidents restent dits ici.
            for message in sorted(set(errors)):
                print(f"  · {message}")
            return

    # Date limite de candidature lue dans la description quand l'annonce la
    # donne en clair (« Application deadline: … », « Date limite : … ») — les
    # sources la fournissent rarement. Jamais devinée, jamais sur un événement.
    n_deadlines = fill_missing_deadlines(deduped)
    print(f"Deadlines de candidature extraites des descriptions : {n_deadlines}")

    jsearch_source = next((source for source in sources if source.name == "jsearch"), None)
    jsearch_metrics = {
        **(jsearch_source.stats if jsearch_source else {"status": "non lancé"}),
        **jsearch_contribution,
    }
    print(
        "Pilote JSearch : "
        f"statut={jsearch_metrics.get('status')} · brut={jsearch_metrics['raw']} · "
        f"nouveautés nettes={jsearch_metrics['unique_increment']} · "
        f"lift={jsearch_metrics['lift_pct']:.2f}%"
    )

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
        # Par board du registre : annonces listées, gardées, déjà connues, requêtes, durée.
        "source_metrics": {
            "jsearch": jsearch_metrics,
            "boards": boards.stats.get("boards", {}),
            # Ce que le run a parcouru : tout (absent), ou les seules pages « saison ».
            **({"scope": "season"} if season else {}),
        },
        "raw_total": len(raw),
        "kept": len(deduped),
        # Lues puis écartées, par board : l'ingestion les retient (`source_seen`, 171).
        "dropped": boards.dropped,
    }
    out_path.with_suffix(".meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    # Ce que chaque board a listé (toutes ses annonces, avant le filtre de titres) : lu par
    # `offers_health.py boards`, qui passe en « expirée » une annonce qui n'y est plus.
    listings = {
        "scanned_at": started.isoformat(timespec="seconds"),
        "boards": {
            source: {"complete": listing.complete, "urls": list(listing.urls)}
            for source, listing in boards.listings.items()
        },
    }
    out_path.with_suffix(".listing.json").write_text(
        json.dumps(listings, ensure_ascii=False), encoding="utf-8"
    )

    elapsed = (datetime.now() - started).total_seconds()
    rel = out_path.relative_to(ROOT.parent) if ROOT.parent in out_path.parents else out_path
    print("\n" + "=" * 64)
    print(f"CSV écrit : {rel}  ({len(deduped)} lignes)")
    print(f"Terminé en {elapsed:.0f}s")
    print("=" * 64)


if __name__ == "__main__":
    main()
