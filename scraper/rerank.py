"""Recalcul du classement — déterministe, sans LLM, idempotent, relançable.

    uv run python rerank.py --all --dry-run     # tous les comptes : ce qui changerait, rien d'écrit
    uv run python rerank.py --all               # le fait
    uv run python rerank.py                     # le compte du client (défaut : le propriétaire)
    uv run python rerank.py --user a@b.c        # un compte précis
    uv run python rerank.py --user-id <uuid> --stale-facts  # le job `rerank` du worker
    uv run python rerank.py --all --report 25   # + répartition des notes et tête du classement
    uv run python rerank.py --all --scheduled   # planifié : rien avant le premier recalcul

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

Aucune note d'IA n'est refaite, aucune n'est recopiée d'une ligne à l'autre, aucun appel
n'est payé : `score_version` n'est pas touché.

Le PREMIER recalcul se lance à la main : il réécrit toutes les lectures. Les lancements
planifiés — après l'ingestion du jour, à la fin de la nuit du Mac — passent `--scheduled` et
ne font rien tant que ce premier recalcul n'a pas eu lieu.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
from collections import Counter, defaultdict
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import cache
from pathlib import Path

from dotenv import load_dotenv
from postgrest import ReturnMethod

import db
import personal
from dedupe import cluster_key, elect, gather
from scoring import ranking, routing, signals
from scoring.eligibility import RESEARCH_KIND

ROOT = Path(__file__).resolve().parent

_FACTS_PAGE = 300  # avec description : pages courtes
_PROGRESS_EVERY = 3000  # une ligne de journal toutes les N annonces lues
_PAGE = 1000
_WRITE = 500
_MAX_ACCOUNT_PASSES = 3  # profil modifié pendant la passe : rejouée, sans boucler sans fin
_FACTS_SELECT = "id,kind,title,company,location,space,description,requirements"
_CLUSTER_SELECT = "id,cluster_key,source,owner_only,scraped_at,location,duplicate_of"
_READING_SELECT = (
    "id,kind,title,company,location,space,source,scraped_at,deadline,added_by,signals,"
    "duplicate_of,score,score_reason,base_score,base_reason,rank_version,rank_flags,"
    "fit_verdict,fit_gaps"
)
_PRIVATE_SELECT = "id,title,location,description,requirements"
_READING_KEYS = ("score", "score_reason", *ranking.RANK_COLUMNS)
# Passe 3 incrémentale (migration 233) : au-delà de tant d'offres à relire, toutes les offres
# du compte par pages (moins de requêtes que par identifiants) ; identifiants par requête GET.
_DIRTY_FULL = 5000
_ID_CHUNK = 150
_SEAL_CHUNK = 5000
_CLUSTERS = "clusters"  # clé de `rank_state` : empreinte de la dernière élection des doublons
# Ce dont dépendent les passes 2 et 3 en plus des données : leur code et les fichiers qu'il lit.
# Une mise en ligne qui change l'un d'eux fait tout relire une fois.
_CODE_FILES = (
    "rerank.py",
    "dedupe.py",
    "fit.py",
    "sources/research.py",
    "top_firms.yaml",
    "research_programs.yaml",
)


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


def plan_duplicates(rows: list[dict], described: set[str]) -> list[dict]:
    """Lignes du catalogue → [{id, duplicate_of}] pour celles dont le verdict change.

    `described` : ids des lignes qui ont leur texte. Une ligne sans clé (rien à comparer)
    n'est jamais un doublon. Une annonce à plusieurs lieux réunit les lignes de chacune de
    ses villes (`dedupe.gather`). Un fait du catalogue : ce qu'un compte suit à son kanban
    n'y entre pas (`plan_readings`)."""
    verdict: dict[str, str | None] = {row["id"]: None for row in rows}
    for members in gather([{**row, "has_description": row["id"] in described} for row in rows]):
        verdict.update(elect(members))
    return [
        {"id": row["id"], "duplicate_of": verdict[row["id"]]}
        for row in rows
        if verdict[row["id"]] != row.get("duplicate_of")
    ]


def _real_note(row: dict) -> int | None:
    """La note d'intérêt d'une ligne si c'est une vraie lecture de l'IA : ni absente, ni à 0
    (écartée par les règles), ni marquée (« [heuristique] », note de repli)."""
    score, reason = ranking.interest(row)
    return score if score and not str(reason or "").startswith("[") else None


def _median(notes: list[int]) -> int:
    """Médiane entière, le demi-point arrondi vers le haut."""
    ordered = sorted(notes)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid] + 1) // 2


def _hidden_copies(
    rows: list[dict], tracked: frozenset[str] | set[str]
) -> tuple[dict[str, str], dict[str, list[int]]]:
    """({copie cachée pour ce compte: ligne gardée}, {ligne visible: notes de l'annonce}).

    Une copie n'est cachée que si le compte VOIT la ligne gardée. Deux exceptions : une offre
    qu'il suit à son kanban (sa carte garde sa note) ; et, quand la ligne gardée n'a pas
    encore de note, la mieux notée de ses copies — elle en tient lieu, pour que l'annonce ne
    disparaisse pas de la liste en attendant que l'IA lise la ligne gardée.

    Les notes de l'annonce : les vraies lectures de l'IA sur la ligne visible et sur les
    copies cachées derrière elle. La même annonce lue sur deux sources reçoit des notes à dix
    points d'écart ; leur médiane ne dépend pas de la copie élue."""
    by_id = {row["id"]: row for row in rows}
    copies: dict[str, list[dict]] = defaultdict(list)
    for row in rows:
        if row.get("duplicate_of") in by_id and row["id"] not in tracked:
            copies[row["duplicate_of"]].append(row)
    hidden: dict[str, str] = {}
    notes: dict[str, list[int]] = {}
    for kept_id, group in copies.items():
        noted = [c for c in group if (ranking.interest(c)[0] or 0) > 0]
        stand_in = None
        if noted and ranking.interest(by_id[kept_id])[0] is None:
            stand_in = min(noted, key=lambda c: (-ranking.interest(c)[0], str(c["id"])))["id"]
        hidden.update({c["id"]: kept_id for c in group if c["id"] != stand_in})
        real = [n for n in map(_real_note, [by_id[kept_id], *group]) if n is not None]
        notes[stand_in or kept_id] = real
    return hidden, notes


def plan_readings(
    rows: list[dict], ranker: ranking.Ranker, tracked: frozenset[str] | set[str] = frozenset()
) -> list[dict]:
    """Offres visibles d'un compte, avec sa lecture → lectures à écrire (celles qui diffèrent).

    `rows` : une ligne par offre visible (`_READING_SELECT`), notée ou non. `tracked` : les
    offres que CE compte suit à son kanban."""
    by_id = {row["id"]: row for row in rows}
    hidden, notes = _hidden_copies(rows, tracked)
    also_on: dict[str, set[str]] = defaultdict(set)  # ligne gardée → sources de ses copies
    for copy_id, kept_id in hidden.items():
        also_on[kept_id].add(ranking.source_label(by_id[copy_id].get("source")))

    writes: list[dict] = []
    for row in rows:
        base_score, base_reason = ranking.interest(row)
        if row["id"] in hidden:
            expected = ranker.duplicate(by_id[hidden[row["id"]]])
        elif ranking.stored_facts(row) is None:
            # Annonce pas encore lue (ou relue) par la passe 1 : sa lecture attend. Sans le
            # texte sous la main, on ne corrige pas une note à moitié.
            continue
        elif base_score is None:
            if ranking.DUPLICATE_FLAG not in (row.get("rank_flags") or []):
                continue  # jamais notée : rien à corriger, aucune ligne à créer
            # N'est plus cachée et n'a jamais été notée : redevient « non notée ».
            expected = {
                "score": None,
                "score_reason": None,
                "rank_version": ranker.version,
                "rank_flags": [],
            }
        else:
            # Plusieurs vraies lectures de la même annonce, dont celle de cette ligne : leur
            # médiane est la note qu'on corrige. Sa note d'intérêt à elle ne change pas.
            peers = notes.get(row["id"], [])
            shown = _median(peers) if len(peers) > 1 and _real_note(row) is not None else None
            expected = ranker.reading(base_score, base_reason, row, shown=shown)
            asides = []
            if also_on[row["id"]] and base_score > 0:
                asides.append(f"aussi sur {', '.join(sorted(also_on[row['id']]))}")
            if shown is not None and shown != base_score:
                asides.append(f"note médiane de {len(peers)} lectures")
            if asides:
                expected["score_reason"] += f" ({' ; '.join(asides)})"
        expected = {"base_score": base_score, "base_reason": base_reason, **expected}
        current = {k: row.get(k) for k in _READING_KEYS} | {
            "rank_flags": row.get("rank_flags") or []
        }
        if expected != current:
            writes.append({"opportunity_id": row["id"], **expected})
    return writes


def plan_eligibility(rows: list[dict], ranker: ranking.Ranker) -> list[dict]:
    """Programmes de recherche lus → leur éligibilité pour CE compte (`fit_verdict`,
    `fit_gaps`), là où elle diffère de ce qui est écrit. Sans modèle, sans note : un programme
    pas encore noté reçoit quand même son éligibilité, l'écran la montre tout de suite."""
    writes: list[dict] = []
    for row in rows:
        if row.get("kind") != RESEARCH_KIND:
            continue
        expected = ranker.eligibility(row)
        if expected is None:
            continue
        current = {"fit_verdict": row.get("fit_verdict"), "fit_gaps": row.get("fit_gaps") or []}
        if expected != current:
            writes.append(
                {
                    "opportunity_id": row["id"],
                    **expected,
                    "fit_checked_at": datetime.now(UTC).isoformat(),
                }
            )
    return writes


# --------------------------------------------------------------------------- #
# Base
# --------------------------------------------------------------------------- #
def _iter_pages(build: Callable[[], object], page: int = _PAGE) -> Iterator[list[dict]]:
    """Les pages d'une requête triée par id (pagination par clé : rien n'est sauté quand des
    lignes sortent du filtre entre deux pages)."""
    last: str | None = None
    while True:
        query = build()
        if last is not None:
            query = query.gt("id", last)
        batch = query.order("id").limit(page).execute().data
        if batch:
            yield batch
        if len(batch) < page:
            return
        last = batch[-1]["id"]


def _pages(build: Callable[[], object], page: int = _PAGE) -> list[dict]:
    return [row for batch in _iter_pages(build, page) for row in batch]


@cache
def code_fingerprint(root: Path = ROOT) -> str:
    """Empreinte du code du classement et des doublons (et des fichiers qu'il lit) : elle entre
    dans les empreintes de la migration 233, pour qu'un code changé fasse tout relire."""
    scoring = (f"scoring/{path.name}" for path in (root / "scoring").glob("*.py"))
    digest = hashlib.sha256()
    for name in sorted({*_CODE_FILES, *scoring}):
        path = root / name  # absent (image incomplète) : compté comme tel, jamais d'arrêt
        digest.update(name.encode() + b"\0" + (path.read_bytes() if path.exists() else b"") + b"\0")
    return digest.hexdigest()[:16]


# Lue à l'IMPORT : le code qui tourne. Lue au premier appel, un `git pull` pendant la passe de
# nuit du Mac scellerait des lectures de l'ancien code avec l'empreinte du nouveau.
code_fingerprint()


def _shortcut(what: str, call):
    """Le résultat d'un raccourci de la migration 233, ou None : migration absente, délai
    dépassé, base muette… L'appelant fait alors la passe complète, comme avant — un raccourci
    en panne coûte des octets, jamais une note."""
    try:
        return call()
    except Exception as exc:  # noqa: BLE001 — APIError de postgrest, ou erreur du pilote
        if not ranking.function_missing(exc):
            print(f"  ⚠ {what} indisponible ({str(exc)[:160]}) : passe complète")
        return None


def _rpc_or_none(client, name: str, params: dict):
    """`.data` de la fonction, ou None (voir `_shortcut`)."""
    return _shortcut(name, lambda: client.rpc(name, params).execute().data)


def _set_facts(client, rows: list[dict]) -> None:
    for i in range(0, len(rows), _WRITE):
        client.rpc("kairo_catalogue_facts_set", {"p_rows": rows[i : i + _WRITE]}).execute()


def started(client) -> bool:
    """Vrai dès qu'un premier recalcul a eu lieu : une annonce du catalogue a ses faits."""
    rows = (
        client.table("opportunity")
        .select("id")
        .is_("added_by", "null")
        .not_.is_("signals", "null")
        .limit(1)
        .execute()
        .data
    )
    return bool(rows)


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
    pages = _iter_pages(
        lambda: (
            client.table("opportunity").select(_FACTS_SELECT).is_("added_by", "null").or_(stale)
        ),
        _FACTS_PAGE,
    )
    for batch in pages:
        planned = plan_facts(batch)
        if not dry_run:
            _set_facts(client, planned)
        elif pending is not None:
            pending.facts.update({p["id"]: p for p in planned})
        done += len(batch)
        if done // _PROGRESS_EVERY > (done - len(batch)) // _PROGRESS_EVERY:
            log(f"  … {done} annonce(s) lue(s)")
    return done


def refresh_duplicates(client, *, dry_run: bool, pending: Pending | None = None) -> tuple[int, int]:
    """Passe 2. (lignes nouvellement cachées, lignes rendues visibles).

    L'élection est une fonction de ce qu'elle lit (et du code) : quand la base dit que rien
    n'en a bougé depuis la dernière (`kairo_cluster_digest`, migration 233), elle rendrait les
    mêmes doublons — le catalogue n'est pas relu. L'empreinte est prise AVANT la lecture : ce
    qui change pendant la passe sera relu à la suivante."""
    digest = (
        None
        if dry_run
        else _rpc_or_none(client, "kairo_cluster_digest", {"p_code": code_fingerprint()})
    )
    if digest is not None:
        stored = _shortcut(
            "rank_state",
            lambda: (
                (client.table("rank_state").select("digest").eq("key", _CLUSTERS).limit(1))
                .execute()
                .data
            ),
        )
        if stored and stored[0]["digest"] == digest:
            return 0, 0
    rows = _pages(
        lambda: client.table("opportunity").select(_CLUSTER_SELECT).is_("added_by", "null")
    )
    if pending is not None:
        rows = pending.apply(rows, "cluster_key")
    # Les offres SANS texte, bien moins nombreuses que les autres : le complément se déduit
    # (avant : les identifiants de tout le catalogue décrit, à chaque passe).
    bare = {
        r["id"]
        for r in _pages(
            lambda: (
                client.table("opportunity")
                .select("id")
                .is_("added_by", "null")
                .is_("description", "null")
            )
        )
    }
    described = {r["id"] for r in rows} - bare
    changes = plan_duplicates(rows, described)
    if not dry_run:
        _set_facts(client, changes)
        if digest is not None:
            _shortcut(
                "rank_state",
                lambda: (
                    client.table("rank_state")
                    .upsert(
                        {
                            "key": _CLUSTERS,
                            "digest": digest,
                            "updated_at": datetime.now(UTC).isoformat(),
                        },
                        on_conflict="key",
                        returning=ReturnMethod.minimal,
                    )
                    .execute()
                ),
            )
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
        rows = _with_own_facts(rows, texts)
    return rows


def _with_own_facts(rows: list[dict], texts: list[dict]) -> list[dict]:
    own = {t["id"]: signals.read(t) for t in texts}
    return [{**r, "signals": own[r["id"]]} if r["id"] in own else r for r in rows]


def _by_ids(client, select: str, ids: list[str]) -> list[dict]:
    out: list[dict] = []
    for i in range(0, len(ids), _ID_CHUNK):
        chunk = ids[i : i + _ID_CHUNK]
        out.extend(client.table(personal.VIEW).select(select).in_("id", chunk).execute().data or [])
    return out


def fetch_dirty(client, version: str) -> list[tuple[str, str | None]] | None:
    """Les offres du compte à relire et leurs groupes de doublons (`kairo_rank_dirty`,
    migration 233) : [(id, empreinte)], l'empreinte vide pour une offre qui ne fait que
    compléter son groupe. None : migration absente."""
    data = _rpc_or_none(client, "kairo_rank_dirty", {"p_version": version})
    return None if data is None else [(row[0], row[1]) for row in data]


def fetch_readings_of(client, ids: list[str]) -> list[dict]:
    """`fetch_readings` restreint à ces offres (passe incrémentale)."""
    rows = _by_ids(client, _READING_SELECT, ids)
    private = [r["id"] for r in rows if r.get("added_by")]
    return _with_own_facts(rows, _by_ids(client, _PRIVATE_SELECT, private)) if private else rows


def seal(client, seen: dict[str, str]) -> None:
    """Pose les empreintes lues avant le calcul sur les lectures du compte (migration 233).
    Un lot non posé est seulement relu à la passe suivante."""
    pairs = [{"id": k, "seen": v} for k, v in seen.items()]
    for i in range(0, len(pairs), _SEAL_CHUNK):
        _rpc_or_none(client, "kairo_rank_seal", {"p_seen": pairs[i : i + _SEAL_CHUNK]})


def fetch_tracked(client, user_id: str) -> set[str]:
    """Les offres que CE compte suit à son kanban (client en service_role : on filtre sur le
    compte pour lequel il agit)."""
    rows = _pages(
        lambda: client.table("application").select("id,opportunity_id").eq("user_id", user_id)
    )
    return {r["opportunity_id"] for r in rows}


def rerank_account(
    client,
    user_id: str,
    *,
    dry_run: bool,
    pending: Pending | None = None,
    top: int = 0,
    log: Callable[[str], None] = print,
) -> int:
    """Passe 3 pour UN compte (`client` agit pour lui). Rend le nombre de lectures écrites.

    Le compte peut modifier son profil pendant que la passe écrit (plusieurs secondes sur un
    gros compte) : elle est rejouée tant que le profil relu à la fin n'est plus celui du
    début, pour ne jamais laisser un classement calculé sur un profil déjà remplacé.

    Incrémentale (migration 233) : seules les offres dont l'empreinte a bougé sont relues,
    avec leurs groupes de doublons, et seules elles peuvent être réécrites — une offre dont
    rien n'a bougé recevrait la lecture qu'elle a déjà. Essai à blanc et compte-rendu : la
    passe complète, comme avant."""
    written = 0
    for _ in range(_MAX_ACCOUNT_PASSES):
        ranker = ranking.load(client, user_id)
        found = None
        if not (dry_run or top):
            found = fetch_dirty(client, f"{ranker.version}:{ranker.inputs}:{code_fingerprint()}")
        if found is None:
            rows, dirty = fetch_readings(client), None
        else:
            dirty = {oid: seen for oid, seen in found if seen is not None}
            ids = [oid for oid, _seen in found]
            many = len(ids) > _DIRTY_FULL
            rows = fetch_readings(client) if many else fetch_readings_of(client, ids)
            log(f"  {len(dirty)} offre(s) à relire ({len(ids)} avec leurs doublons)")
        if pending is not None:
            rows = pending.apply(rows, "signals", "duplicate_of")
        writes = plan_readings(rows, ranker, fetch_tracked(client, user_id))
        fits = plan_eligibility(rows, ranker)
        if dirty is not None:
            writes = [w for w in writes if w["opportunity_id"] in dirty]
            fits = [w for w in fits if w["opportunity_id"] in dirty]
        if not dry_run:
            personal.write(client, writes, user_id=user_id)
            personal.write(client, fits, user_id=user_id)
            if dirty:
                # Seulement les offres effectivement lues et calculées : une offre sortie de la
                # vue entre-temps n'a pas eu sa lecture, elle ne reçoit pas d'empreinte.
                read = {r["id"] for r in rows}
                seal(client, {oid: seen for oid, seen in dirty.items() if oid in read})
        written += len(writes) + len(fits)
        if dry_run:
            break
        again = ranking.load(client, user_id)
        if (again.version, again.inputs) == (ranker.version, ranker.inputs):
            break
    if top:
        print_report(rows, writes, top, log)
    return written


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
    """Les comptes qui ont un profil ET accès à Kairo, plus le propriétaire (identifiants).

    Même règle que `kairo_has_access()` (migration 140) : paywall allumé, un compte sans
    abonnement en cours ne voit aucune offre (RLS) — recalculer ses ~40 000 lectures trois fois
    par jour ne servait qu'à relire le catalogue (~35 Mo d'egress par compte et par passe). Il
    retrouve un classement frais dès son abonnement : un changement de profil enfile son
    propre recalcul (job `rerank`), et la passe planifiée suivante le reprend. Un compte suspendu
    (241) n'est jamais repris, paywall allumé ou non."""
    ids = [r["user_id"] for r in _pages(lambda: client.table("profile").select("id,user_id"))]
    owner = db.owner_id(client)
    blocked = routing.blocked_users(client)
    accounts = [
        a
        for a in dict.fromkeys([*([owner] if owner else []), *[i for i in ids if i]])
        if a == owner or str(a) not in blocked
    ]
    if not _paywall_on(client):
        return accounts
    paying = routing.subscribed_users(client, {a for a in accounts if a != owner})
    return [a for a in accounts if a == owner or a in paying]


def _paywall_on(client) -> bool:
    """`kairo_config.paywall` (migration 140) ; illisible ou absent : éteint (tous les comptes)."""
    try:
        rows = client.table("kairo_config").select("paywall").limit(1).execute().data or []
    except Exception:  # noqa: BLE001 — base sans la 140 : pas de paywall
        return False
    return bool(rows and rows[0].get("paywall"))


def run(
    client,
    user_ids: list[str],
    *,
    dry_run: bool,
    facts: bool = True,
    stale_only: bool = False,
    if_changed: bool = False,
    top: int = 0,
    client_for: Callable[[str], object] | None = None,
    log: Callable[[str], None] = print,
) -> Report:
    """Les trois passes. `client_for(user_id)` rend le client qui agit pour un compte.

    `stale_only` (le job d'un compte) : les annonces à relire le sont, mais les doublons ne
    sont réélus que si l'une d'elles l'a été — la clé de doublon ne change pas sans cela, et
    cette passe relit tout le catalogue.

    `if_changed` (la passe saison) : aucune annonce relue et aucun doublon déplacé → les
    lectures des comptes ne peuvent pas avoir changé, la passe 3 (tout le catalogue de chaque
    compte, ~35 Mo d'egress) est sautée. Un profil modifié et une note de l'IA enfilent leur
    propre job `rerank` ; le scan quotidien et le résumé du jour refont tout."""
    report = Report()
    pending = Pending() if dry_run else None
    if facts:
        report.facts = refresh_facts(client, dry_run=dry_run, pending=pending, log=log)
        log(f"▸ faits du catalogue : {report.facts} annonce(s) (re)lue(s)")
    if facts and (report.facts or not stale_only):
        report.duplicates_set, report.duplicates_cleared = refresh_duplicates(
            client, dry_run=dry_run, pending=pending
        )
        log(
            f"▸ doublons : {report.duplicates_set} ligne(s) cachée(s) derrière une autre source, "
            f"{report.duplicates_cleared} rendue(s) visible(s)"
        )
    if (
        if_changed
        and facts
        and not (report.facts or report.duplicates_set or report.duplicates_cleared)
    ):
        log("▸ rien de neuf au catalogue : lectures des comptes inchangées, non relues")
        return report
    client_for = client_for or (lambda user_id: db.get_client(acting_for=user_id))
    owner = db.owner_id(client)
    verb = "à écrire" if dry_run else "écrite(s)"
    for user_id in user_ids:
        log(f"▸ compte {'propriétaire' if user_id == owner else user_id[:8] + '…'}")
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
    who.add_argument(
        "--all", action="store_true", help="tous les comptes qui ont un profil et accès à Kairo"
    )
    who.add_argument("--user", default=None, help="email d'un compte précis")
    who.add_argument(
        "--user-id",
        default=None,
        help="identifiant d'un compte précis (le worker : aucune adresse dans un journal)",
    )
    ap.add_argument("--dry-run", action="store_true", help="dit ce qui changerait, n'écrit rien")
    how = ap.add_mutually_exclusive_group()
    how.add_argument(
        "--skip-facts", action="store_true", help="ne relit ni les annonces ni les doublons"
    )
    how.add_argument(
        "--stale-facts",
        action="store_true",
        help="relit les annonces à relire ; les doublons seulement si l'une d'elles l'a été "
        "(le job d'un compte)",
    )
    ap.add_argument(
        "--if-changed",
        action="store_true",
        help="ne relit les lectures des comptes que si une annonce ou un doublon a changé "
        "(la passe saison)",
    )
    ap.add_argument(
        "--scheduled",
        action="store_true",
        help="lancement planifié : ne fait rien tant que le premier recalcul n'a pas été "
        "lancé à la main",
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
    if args.scheduled and not started(client):
        print(
            "Premier recalcul pas encore lancé (aucune annonce n'a ses faits) : rien fait. "
            "À lancer à la main : uv run python rerank.py --all"
        )
        return
    if args.all:
        user_ids = accounts_to_rerank(client)
    elif args.user:
        user_id = routing.user_id_for(client, args.user.strip().lower())
        if not user_id:
            raise SystemExit(f"compte inconnu : {args.user}")
        user_ids = [user_id]
    elif args.user_id:
        user_ids = [args.user_id.strip()]
    else:
        user_ids = [personal.user_of(client)]

    if args.dry_run:
        print("--dry-run : rien n'est écrit ; les trois passes sont calculées en mémoire.")
    report = run(
        client,
        user_ids,
        dry_run=args.dry_run,
        facts=not args.skip_facts,
        stale_only=args.stale_facts,
        if_changed=args.if_changed,
        top=args.report,
    )
    total = sum(report.accounts.values())
    print(
        f"Terminé : {report.facts} annonce(s) lue(s), "
        f"{report.duplicates_set + report.duplicates_cleared} changement(s) de doublon, "
        f"{total} lecture(s) {'à écrire' if args.dry_run else 'écrite(s)'} "
        f"sur {len(report.accounts)} compte(s). Aucun appel à une IA."
    )


if __name__ == "__main__":
    main()
