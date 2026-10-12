"""Recalcul du classement — déterministe, sans LLM, idempotent, relançable.

    uv run python rerank.py --all --dry-run     # tous les comptes : ce qui changerait, rien d'écrit
    uv run python rerank.py --all               # le fait
    uv run python rerank.py                     # le compte du client (défaut : le propriétaire)
    uv run python rerank.py --user a@b.c        # un compte précis
    uv run python rerank.py --all --report 25   # + répartition des notes et tête du classement

Trois passes, chacune ne réécrit que ce qui diffère (une seconde exécution n'écrit rien) :

1. **faits du catalogue** — les annonces jamais lues, ou dont le texte a changé depuis (la
   base remet alors `signals` / `cluster_key` à NULL, migration 091) : pays, langue, niveau
   demandé, sponsoring (`scoring/signals.py`) et clé de doublon (`dedupe.py`) ;
2. **doublons** — par clé, la ligne gardée et celles qui pointent vers elle
   (`opportunity.duplicate_of`). Rien n'est supprimé ;
3. **lectures de chaque compte** — `score` = la note d'intérêt (`base_score`) corrigée par
   la faisabilité pour CE profil (`scoring/feasibility.py`) ; une ligne cachée derrière la
   même annonce d'une autre source passe à 0 avec la raison « [doublon] … ». Une lecture
   d'avant ce chantier (sans `base_score`) : sa note devient sa note d'intérêt, une fois.

Aucune note d'IA n'est refaite, aucun appel n'est payé : `score_version` n'est pas touché.
À lancer après un changement de barème, de profil, ou après une ingestion (le scan du jour
et la nuit du Mac le font).
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

import db
import personal
from dedupe import cluster_key, elect
from scoring import ranking, routing, signals

ROOT = Path(__file__).resolve().parent

_FACTS_PAGE = 300  # avec description : pages courtes
_PAGE = 1000
_WRITE = 500
_FACTS_SELECT = "id,title,company,location,space,description,requirements"
_CLUSTER_SELECT = "id,cluster_key,source,scraped_at,location,duplicate_of"
_READING_SELECT = (
    "id,title,company,location,space,source,scraped_at,deadline,added_by,signals,duplicate_of,"
    "score,score_reason,score_version,base_score,base_reason,rank_version,rank_flags"
)
_PRIVATE_SELECT = "id,title,location,description,requirements"
_READING_KEYS = ("score", "score_reason", "base_score", "base_reason", "rank_version", "rank_flags")


# --------------------------------------------------------------------------- #
# Plans — purs : ce qu'il faut écrire, d'après ce qui est en base
# --------------------------------------------------------------------------- #
def plan_facts(rows: list[dict]) -> list[dict]:
    """Annonces à (re)lire → [{id, signals, cluster_key}]."""
    return [
        {
            "id": row["id"],
            "signals": signals.read(row),
            "cluster_key": cluster_key(
                row.get("title"), row.get("company"), row.get("location"), row.get("space") or ""
            ),
        }
        for row in rows
    ]


def plan_duplicates(rows: list[dict], described: set[str], tracked: set[str]) -> list[dict]:
    """Lignes du catalogue → [{id, duplicate_of}] pour celles dont le verdict change.

    `described` : ids des lignes qui ont leur texte ; `tracked` : ids suivis au kanban par un
    compte, jamais cachés. Une ligne sans clé (rien à comparer) n'est jamais un doublon."""
    groups: dict[str, list[dict]] = defaultdict(list)
    verdict: dict[str, str | None] = {}
    for row in rows:
        key = row.get("cluster_key")
        if key:
            groups[key].append(
                {
                    **row,
                    "has_description": row["id"] in described,
                    "tracked": row["id"] in tracked,
                }
            )
        else:
            verdict[row["id"]] = None
    for members in groups.values():
        verdict.update(elect(members))
    return [
        {"id": row["id"], "duplicate_of": verdict[row["id"]]}
        for row in rows
        if verdict[row["id"]] != row.get("duplicate_of")
    ]


def _interest(row: dict) -> tuple[int | None, str | None]:
    """La note d'intérêt d'une lecture. Lecture d'avant ce chantier : sa note EST la note
    d'intérêt (une seule fois : dès qu'elle est recalculée, `rank_version` est posé)."""
    if row.get("rank_version") is None and row.get("base_score") is None:
        return row.get("score"), row.get("score_reason")
    return row.get("base_score"), row.get("base_reason")


def plan_readings(rows: list[dict], ranker: ranking.Ranker) -> list[dict]:
    """Offres visibles d'un compte, avec sa lecture → lectures à écrire (celles qui diffèrent).

    `rows` : une ligne par offre visible (`_READING_SELECT`), notée ou non."""
    by_id = {row["id"]: row for row in rows}
    copies: dict[str, list[dict]] = defaultdict(list)  # ligne gardée → ses copies visibles
    for row in rows:
        if row.get("duplicate_of") in by_id:
            copies[row["duplicate_of"]].append(row)

    writes: list[dict] = []
    for row in rows:
        was_duplicate = ranking.DUPLICATE_FLAG in (row.get("rank_flags") or [])
        base_score, base_reason = _interest(row)
        keys = _READING_KEYS
        kept = by_id.get(row.get("duplicate_of"))
        if kept is not None:
            expected = ranker.duplicate(kept)
        elif ranking.stored_facts(row) is None:
            # Annonce pas encore lue (ou relue) par la passe 1 : sa lecture attend. Sans le
            # texte sous la main, on ne corrige pas une note à moitié.
            continue
        else:
            inherited: dict = {}
            noted = [c for c in copies.get(row["id"], []) if (_interest(c)[0] or 0) > 0]
            if base_score is None and noted:
                # La ligne gardée n'a pas de note, une copie en a une : c'est la même annonce,
                # elle garde sa note (la meilleure) et l'IA n'est pas rappelée pour elle.
                donor = min(noted, key=lambda c: (-_interest(c)[0], str(c["id"])))
                base_score, base_reason = _interest(donor)
                inherited = {"score_version": donor.get("score_version")}
                keys = (*_READING_KEYS, "score_version")
            if base_score is None:
                if not was_duplicate:
                    continue  # jamais notée : rien à corriger, aucune ligne à créer
                # N'est plus un doublon et n'a jamais été notée : redevient « non notée ».
                expected = {
                    "score": None,
                    "score_reason": None,
                    "rank_version": ranker.version,
                    "rank_flags": [],
                }
            else:
                expected = {**ranker.reading(base_score, base_reason, row), **inherited}
                also = sorted(
                    {ranking.source_label(c.get("source")) for c in copies.get(row["id"], [])}
                )
                if also and base_score > 0:
                    expected["score_reason"] += f" (aussi sur {', '.join(also)})"
        expected = {"base_score": base_score, "base_reason": base_reason, **expected}
        current = {k: row.get(k) for k in keys} | {"rank_flags": row.get("rank_flags") or []}
        if expected != current:
            writes.append({"opportunity_id": row["id"], **expected})
    return writes


# --------------------------------------------------------------------------- #
# Base
# --------------------------------------------------------------------------- #
def _pages(build: Callable[[], object], page: int = _PAGE) -> list[dict]:
    """Toutes les lignes d'une requête triée par id (pagination par clé : rien n'est sauté
    quand des lignes sortent du filtre entre deux pages)."""
    rows: list[dict] = []
    last: str | None = None
    while True:
        query = build()
        if last is not None:
            query = query.gt("id", last)
        batch = query.order("id").limit(page).execute().data
        rows += batch
        if len(batch) < page:
            return rows
        last = batch[-1]["id"]


def _set_facts(client, rows: list[dict]) -> None:
    for i in range(0, len(rows), _WRITE):
        client.rpc("kairo_catalogue_facts_set", {"p_rows": rows[i : i + _WRITE]}).execute()


@dataclass(slots=True)
class Report:
    facts: int = 0
    duplicates_set: int = 0
    duplicates_cleared: int = 0
    accounts: dict[str, int] = field(default_factory=dict)  # compte → lectures écrites


@dataclass(slots=True)
class Pending:
    """Essai à blanc : ce que les passes 1 et 2 AURAIENT écrit au catalogue, gardé en mémoire
    pour que la passe 3 annonce les mêmes lectures que l'exécution réelle."""

    facts: dict[str, dict] = field(default_factory=dict)  # id → {signals, cluster_key}
    duplicate_of: dict[str, str | None] = field(default_factory=dict)

    def apply(self, rows: list[dict], *keys: str) -> list[dict]:
        out = []
        for row in rows:
            patch = {k: v for k, v in self.facts.get(row["id"], {}).items() if k in keys}
            if "duplicate_of" in keys and row["id"] in self.duplicate_of:
                patch["duplicate_of"] = self.duplicate_of[row["id"]]
            out.append({**row, **patch} if patch else row)
        return out


def refresh_facts(
    client, *, dry_run: bool, pending: Pending | None = None, log: Callable[[str], None] = print
) -> int:
    """Passe 1. Lit les annonces sans faits à jour, par pages : en `dry_run` rien n'est écrit."""
    stale = f"signals.is.null,cluster_key.is.null,signals->>v.neq.{signals.VERSION}"
    done = 0
    last: str | None = None
    while True:
        query = client.table("opportunity").select(_FACTS_SELECT).is_("added_by", "null").or_(stale)
        if last is not None:
            query = query.gt("id", last)
        batch = query.order("id").limit(_FACTS_PAGE).execute().data
        if not batch:
            return done
        planned = plan_facts(batch)
        if not dry_run:
            _set_facts(client, planned)
        elif pending is not None:
            pending.facts.update({p["id"]: p for p in planned})
        done += len(batch)
        last = batch[-1]["id"]
        if done % 3000 < _FACTS_PAGE:
            log(f"  … {done} annonce(s) lue(s)")
        if len(batch) < _FACTS_PAGE:
            return done


def refresh_duplicates(client, *, dry_run: bool, pending: Pending | None = None) -> tuple[int, int]:
    """Passe 2. (lignes nouvellement cachées, lignes rendues visibles)."""
    rows = _pages(
        lambda: client.table("opportunity").select(_CLUSTER_SELECT).is_("added_by", "null")
    )
    if pending is not None:
        rows = pending.apply(rows, "cluster_key")
    described = {
        r["id"]
        for r in _pages(
            lambda: (
                client.table("opportunity")
                .select("id")
                .is_("added_by", "null")
                .not_.is_("description", "null")
            )
        )
    }
    changes = plan_duplicates(rows, described, db.tracked_opportunity_ids(client))
    if not dry_run:
        _set_facts(client, changes)
    elif pending is not None:
        pending.duplicate_of.update({c["id"]: c["duplicate_of"] for c in changes})
    hidden = sum(1 for c in changes if c["duplicate_of"])
    return hidden, len(changes) - hidden


def fetch_readings(client) -> list[dict]:
    """Les offres visibles du compte pour lequel `client` agit, avec sa lecture.

    Ses offres PRIVÉES (ajoutées à la main) n'ont pas de faits au catalogue : ils sont lus
    ici, dans leur texte."""
    rows = _pages(lambda: client.table(personal.VIEW).select(_READING_SELECT))
    if any(r.get("added_by") for r in rows):
        texts = _pages(
            lambda: client.table(personal.VIEW).select(_PRIVATE_SELECT).not_.is_("added_by", "null")
        )
        own = {t["id"]: signals.read(t) for t in texts}
        rows = [{**r, "signals": own[r["id"]]} if r["id"] in own else r for r in rows]
    return rows


def rerank_account(
    client,
    user_id: str,
    *,
    dry_run: bool,
    pending: Pending | None = None,
    top: int = 0,
    log: Callable[[str], None] = print,
) -> int:
    """Passe 3 pour UN compte (`client` agit pour lui). Rend le nombre de lectures écrites."""
    ranker = ranking.load(client, user_id)
    rows = fetch_readings(client)
    if pending is not None:
        rows = pending.apply(rows, "signals", "duplicate_of")
    writes = plan_readings(rows, ranker)
    if not dry_run:
        personal.write(client, writes, user_id=user_id)
    if top:
        print_report(rows, writes, top, log)
    return len(writes)


# --------------------------------------------------------------------------- #
# Compte-rendu
# --------------------------------------------------------------------------- #
_BUCKETS = ((90, "90-100"), (80, "80-89"), (70, "70-79"), (60, "60-69"), (50, "50-59"), (1, "1-49"))


def _bucket(score: int | None) -> str:
    if score is None:
        return "sans note"
    return next((label for floor, label in _BUCKETS if score >= floor), "0")


def print_report(
    rows: list[dict], writes: list[dict], top: int, log: Callable[[str], None]
) -> None:
    """Répartition avant → après et tête du classement, d'après le plan (écrit ou non)."""
    after = {w["opportunity_id"]: w for w in writes}
    before_counts: Counter[str] = Counter()
    after_counts: Counter[str] = Counter()
    ranked: list[tuple[int, dict]] = []
    for row in rows:
        new = after.get(row["id"], row)
        before_counts[_bucket(row.get("score"))] += 1
        after_counts[_bucket(new.get("score"))] += 1
        if new.get("score"):
            ranked.append((new["score"], row))
    log(f"  {'note':>9} {'avant':>7} {'après':>7}")
    for label in [label for _, label in _BUCKETS] + ["0", "sans note"]:
        log(f"  {label:>9} {before_counts[label]:>7} {after_counts[label]:>7}")
    flags = Counter(f for w in writes for f in w.get("rank_flags") or [])
    if flags:
        log("  relevés : " + ", ".join(f"{name} × {n}" for name, n in flags.most_common()))
    # Comme l'Inbox : meilleure note d'abord, la plus récente à note égale.
    ranked.sort(
        key=lambda item: (str(item[1].get("scraped_at") or ""), str(item[1]["id"])), reverse=True
    )
    ranked.sort(key=lambda item: -item[0])
    log(f"  tête du classement ({min(top, len(ranked))}) :")
    for score, row in ranked[:top]:
        log(
            f"  {score:>3} (était {str(row.get('score')):>4})  {str(row.get('title'))[:54]:<54}  "
            f"{str(row.get('company'))[:20]:<20}  {str(row.get('location'))[:26]}"
        )


# --------------------------------------------------------------------------- #
# Run
# --------------------------------------------------------------------------- #
def accounts_to_rerank(client) -> list[str]:
    """Tous les comptes qui ont un profil, plus le propriétaire (identifiants)."""
    ids = [r["user_id"] for r in _pages(lambda: client.table("profile").select("id,user_id"))]
    owner = db._owner_id(client)
    return list(dict.fromkeys([*([owner] if owner else []), *[i for i in ids if i]]))


def run(
    client,
    user_ids: list[str],
    *,
    dry_run: bool,
    facts: bool = True,
    top: int = 0,
    client_for: Callable[[str], object] | None = None,
    log: Callable[[str], None] = print,
) -> Report:
    """Les trois passes. `client_for(user_id)` rend le client qui agit pour un compte."""
    report = Report()
    pending = Pending() if dry_run else None
    if facts:
        report.facts = refresh_facts(client, dry_run=dry_run, pending=pending, log=log)
        log(f"▸ faits du catalogue : {report.facts} annonce(s) (re)lue(s)")
        report.duplicates_set, report.duplicates_cleared = refresh_duplicates(
            client, dry_run=dry_run, pending=pending
        )
        log(
            f"▸ doublons : {report.duplicates_set} ligne(s) cachée(s) derrière une autre source, "
            f"{report.duplicates_cleared} rendue(s) visible(s)"
        )
    client_for = client_for or (lambda user_id: db.get_client(acting_for=user_id))
    owner_id = db._owner_id(client)
    verb = "à écrire" if dry_run else "écrite(s)"
    for user_id in user_ids:
        label = "propriétaire" if user_id == owner_id else f"{user_id[:8]}…"
        log(f"▸ compte {label}")
        written = rerank_account(
            client_for(user_id), user_id, dry_run=dry_run, pending=pending, top=top, log=log
        )
        report.accounts[user_id] = written
        log(f"  {written} lecture(s) {verb}")
    return report


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Recalcule le classement (faisabilité, doublons) sans appeler d'IA."
    )
    who = ap.add_mutually_exclusive_group()
    who.add_argument("--all", action="store_true", help="tous les comptes qui ont un profil")
    who.add_argument("--user", default=None, help="email d'un compte précis")
    ap.add_argument("--dry-run", action="store_true", help="dit ce qui changerait, n'écrit rien")
    ap.add_argument(
        "--skip-facts", action="store_true", help="ne relit ni les annonces ni les doublons"
    )
    ap.add_argument(
        "--report",
        type=int,
        default=0,
        metavar="N",
        help="répartition des notes et N premières offres de chaque compte",
    )
    args = ap.parse_args()

    client = db.get_client()
    if args.all:
        user_ids = accounts_to_rerank(client)
    elif args.user:
        user_id = routing.user_id_for(client, args.user.strip().lower())
        if not user_id:
            raise SystemExit(f"compte inconnu : {args.user}")
        user_ids = [user_id]
    else:
        user_ids = [personal.user_of(client)]

    if args.dry_run:
        print("--dry-run : rien n'est écrit ; les trois passes sont calculées en mémoire.")
    report = run(client, user_ids, dry_run=args.dry_run, facts=not args.skip_facts, top=args.report)
    total = sum(report.accounts.values())
    print(
        f"Terminé : {report.facts} annonce(s) lue(s), "
        f"{report.duplicates_set + report.duplicates_cleared} changement(s) de doublon, "
        f"{total} lecture(s) {'à écrire' if args.dry_run else 'écrite(s)'} "
        f"sur {len(report.accounts)} compte(s). Aucun appel à une IA."
    )


if __name__ == "__main__":
    main()
