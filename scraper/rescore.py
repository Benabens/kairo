"""Rattrapage / re-scoring des offres en base — par lots, reprise possible.

    uv run python rescore.py --limit 300              # local : backend de KAIRO_LLM_BACKEND
    uv run python rescore.py --backend claude-cli     # force la CLI Claude Code (gratuit)
    uv run python rescore.py --backend sdk            # CI / prod (ANTHROPIC_API_KEY)
    uv run python rescore.py --dry-run                # plan + coût estimé, aucun appel
    uv run python rescore.py --confirm-mass-rescore   # renote TOUT l'ancien profil

Deux populations, traitées dans cet ordre :

1. offres SANS score (run CI sans clé, quota atteint) — rattrapage prioritaire,
   les plus récentes d'abord, plafonné par --limit (KAIRO_MAX_NEW_SCORES, 400
   par défaut ; 0 = tout le backlog) ;
2. offres notées avec une ANCIENNE stratégie (mots-clés changés dans Réglages,
   prompt, modèle, ou score heuristique « mock ») — les MIEUX NOTÉES d'abord :
   ce sont elles qui faussent le haut du classement (26 repli(s) à 100 en tête
   de l'Inbox le 17/09) — re-scoring plafonné par --max-stale
   (KAIRO_MAX_RESCORE_STALE, 100 par défaut). Tout renoter d'un coup exige
   --confirm-mass-rescore (input `mass_rescore` du workflow) ; le coût estimé
   est affiché avant tout appel.

Le compte-rendu final dit comment les notes renotées ont bougé (moyenne avant
→ après, hausses / baisses, anciens 90+ confirmés ou non).

Le backlog se traite par lots successifs : chaque ligne notée sort de la
population « sans score », relancer la même commande reprend là où on s'est
arrêté (Ctrl-C compris). Une offre n'est jamais notée deux fois dans un run.

Jamais de score inventé : un lot dont le backend échoue (ou une offre absente
de sa réponse) reste tel quel et sera retenté au prochain run ; après
--max-failures échecs consécutifs, le run s'arrête proprement.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

import db
import personal
import switches
from ingest import KIND_ALIASES, NON_CORRECTABLE_KINDS, SPACE_BY_KIND, load_profile
from scoring import jobs, limiter, llm, plans, ranking, routing
from scoring.version import SPACES, score_versions, still_valid_versions

ROOT = Path(__file__).resolve().parent

_BATCH = 20
_PAGE = 200
# Écriture d'un score : tentatives et répit entre deux (réseau/PostgREST capricieux).
_WRITE_RETRIES = 3
_WRITE_BACKOFF = 2.0
# `signals` : les faits de l'annonce, pour corriger la note dès son écriture ; `base_score` :
# la note d'intérêt d'avant, pour dire comment elle a bougé.
_SELECT = (
    "id,title,company,location,kind,space,description,score,score_reason,score_version,"
    "signals,base_score,base_reason,rank_version,added_by"
)
# Titres de la famille « Stage / intern » (même regex que score_diff.py) : avec
# --exclude-intern-titles, ces lignes ne sont jamais renotées — un rescore
# limité aux postes salariés laisse cette famille identique à l'unité près.
INTERN_TITLE_RE = (
    r"\mintern(ship|s)?\M|\mstage\M|stagiaire|co-?op\M|working student|werkstudent|praktik"
)
def estimate_cost_usd(n_offers: int, model: str) -> float:
    """Coût LLM approximatif (USD) pour noter `n_offers` offres avec `model` — tokens
    mesurés par offre × grille du modèle (`scoring/plans.py`, `scoring/models.py`)."""
    return plans.estimate_usd("rescore", n_offers, model=model) if n_offers else 0.0


def plan_rescore(
    unscored: list[dict],
    stale: list[dict],
    max_unscored: int,
    max_stale: int,
    confirm_mass: bool,
) -> tuple[list[dict], list[str]]:
    """Borne les deux populations ; retourne (offres à noter, notes explicatives).

    Les offres sans score passent d'abord (0 = illimité). Les offres à ancienne
    stratégie sont plafonnées à `max_stale` sauf confirmation explicite.
    """
    notes: list[str] = []
    if max_unscored > 0 and len(unscored) > max_unscored:
        notes.append(
            f"{len(unscored) - max_unscored} offre(s) sans score différée(s) "
            f"(plafond {max_unscored} par run)"
        )
        unscored = unscored[:max_unscored]
    if stale and not confirm_mass and len(stale) > max_stale:
        notes.append(
            f"{len(stale)} offre(s) notée(s) avec une ancienne stratégie : re-scoring "
            f"plafonné à {max_stale} par run — relance avec --confirm-mass-rescore "
            "pour tout renoter d'un coup"
        )
        stale = stale[:max_stale]
    # Garde-fou : une même ligne ne part jamais deux fois dans le run.
    seen: set[str] = set()
    rows: list[dict] = []
    for row in unscored + stale:
        if row["id"] in seen:
            continue
        seen.add(row["id"])
        rows.append(row)
    return rows, notes


def _fetch(build: Callable[[], object], limit: int) -> list[dict]:
    """Pagine une requête PostgREST jusqu'à `limit` lignes (0 = tout)."""
    rows: list[dict] = []
    while limit <= 0 or len(rows) < limit:
        hi = len(rows) + _PAGE - 1 if limit <= 0 else min(len(rows) + _PAGE, limit) - 1
        page = build().range(len(rows), hi).execute().data  # type: ignore[attr-defined]
        rows.extend(page)
        if len(page) < _PAGE:
            break
    return rows


def stale_filter(
    versions: dict[str, str],
    space: str | None = None,
    also_valid: dict[str, set[str]] | None = None,
) -> str:
    """Filtre PostgREST `or=(…)` des offres notées avec une version qui n'est NI celle de
    leur espace, NI une de celles qui restent valables (`also_valid` : notes d'un modèle
    précédent) — ou sans version. Limité à `space` si donné."""

    def differs(s: str) -> str:
        accepted = [versions[s], *sorted((also_valid or {}).get(s, set()) - {versions[s]})]
        if len(accepted) == 1:
            return f"score_version.neq.{accepted[0]}"
        return f"score_version.not.in.({','.join(accepted)})"

    if space:
        return f"score_version.is.null,{differs(space)}"
    per_space = ",".join(f"and(space.eq.{s},{differs(s)})" for s in SPACES if s in versions)
    return f"score_version.is.null,{per_space}"


def fetch_candidates(
    client,
    versions: dict[str, str],
    max_unscored: int,
    max_stale: int,
    confirm_mass: bool,
    *,
    space: str | None = None,
    exclude_intern_titles: bool = False,
    also_valid: dict[str, set[str]] | None = None,
) -> tuple[list[dict], list[dict]]:
    """(sans score, à ancienne stratégie) — hors offres écartées par les règles.

    Sans score : les plus récentes d'abord. Ancienne stratégie : les mieux
    notées d'abord — une note obsolète ou heuristique à 95 trompe plus qu'une
    à 40 —, puis les plus récentes. `versions` : version courante PAR ESPACE
    (scoring/version.py) ; `space` restreint le périmètre à un espace.
    """

    def base(*order: str):
        q = personal.without_copies(
            client.table(personal.VIEW)
            .select(_SELECT)
            .or_(personal.NOT_DROPPED)
            .neq("kind", personal.UNSCORED_KIND)
        )
        if space:
            q = q.eq("space", space)
        if exclude_intern_titles:
            q = q.filter("title", "not.imatch", INTERN_TITLE_RE)
        for col in order:
            q = q.order(col, desc=True)
        return q.order("id")  # départage stable : la pagination ne saute ni ne répète rien

    def unscored_q():
        return base("scraped_at").is_("score", "null")

    def stale_q():
        return (
            base("score", "scraped_at")
            .not_.is_("score", "null")
            .or_(stale_filter(versions, space, also_valid))
        )

    unscored = _fetch(unscored_q, max_unscored)
    # On lit les « stale » au-delà du plafond pour annoncer le retard réel,
    # borné pour ne pas télécharger toute la base sans confirmation.
    stale = _fetch(stale_q, 0 if confirm_mass else max(max_stale * 5, 500))
    return unscored, stale


def count_stale(
    client,
    versions: dict[str, str],
    *,
    space: str | None = None,
    exclude_intern_titles: bool = False,
    also_valid: dict[str, set[str]] | None = None,
) -> int | None:
    """Offres notées avec une AUTRE version que celle de leur espace (hors écartées) —
    le VRAI reste à renoter, non borné par la page lue par `fetch_candidates`."""
    try:
        q = (
            personal.without_copies(
                client.table(personal.VIEW)
                .select("id", count="exact", head=True)
                .or_(personal.NOT_DROPPED)
            )
            .not_.is_("score", "null")
            .or_(stale_filter(versions, space, also_valid))
        )
        if space:
            q = q.eq("space", space)
        if exclude_intern_titles:
            q = q.filter("title", "not.imatch", INTERN_TITLE_RE)
        return q.execute().count
    except Exception:  # noqa: BLE001 — purement informatif
        return None


def count_unscored(client) -> int | None:
    """Offres encore sans score (hors écartées) — pour dire ce qui reste à faire."""
    try:
        res = (
            client.table(personal.VIEW)
            .select("id", count="exact", head=True)
            .is_("score", "null")
            .or_(personal.NOT_DROPPED)
            .execute()
        )
        return res.count
    except Exception:  # noqa: BLE001 — purement informatif
        return None


# --------------------------------------------------------------------------- #
# Boucle de scoring — pure vis-à-vis de la base (client LLM + writer injectés)
# --------------------------------------------------------------------------- #
class WriteError(RuntimeError):
    """Écriture en base impossible après plusieurs tentatives — la ligne reste NULL."""


@dataclass
class RunReport:
    scored: int = 0
    batches: int = 0
    failed_batches: int = 0
    # Offres d'un lot réussi mais absentes de la réponse (retentées au prochain run).
    left_unscored: int = 0
    # Scores obtenus mais non écrits (base injoignable) — retentés au prochain run.
    write_failures: int = 0
    stopped_early: bool = False
    interrupted: bool = False
    # (ligne, score) des offres notées — pour les exemples du compte-rendu.
    examples: list[tuple[dict, llm.Scored]] = field(default_factory=list)


def score_rows(
    rows: list[dict],
    profile: dict,
    client: llm.LLMClient,
    write: Callable[[dict, llm.Scored], None],
    *,
    workers: int = 1,
    batch_size: int = _BATCH,
    max_failures: int = 3,
    log: Callable[[str], None] = print,
) -> RunReport:
    """Note `rows` par lots de `batch_size`, `workers` lots en parallèle.

    Chaque ligne notée est écrite immédiatement via `write` (donc un Ctrl-C ne
    perd que le lot en cours). Un lot en échec — ou une offre absente de la
    réponse — n'écrit rien. Une écriture qui échoue (`WriteError`) laisse la
    ligne NULL, retentée au prochain run. Après `max_failures` lots ratés
    d'affilée (LLM ou base), on s'arrête : on ne tourne pas à vide.
    """
    batches = [rows[i : i + batch_size] for i in range(0, len(rows), batch_size)]
    report = RunReport()
    consecutive = 0
    started = time.monotonic()
    workers = max(1, workers)

    def _score(batch: list[dict]) -> list[llm.Scored | None]:
        return client.score_batch(profile, batch, [[] for _ in batch])

    # Mode lot (sdk, Message Batches) : TOUS les lots partent en une seule
    # soumission — sinon des vagues de `workers` lots, notés en parallèle.
    batch_mode = getattr(client, "batch_mode", False)
    step = len(batches) if batch_mode else workers
    pool = ThreadPoolExecutor(max_workers=workers)
    try:
        for w in range(0, len(batches), max(1, step)):
            wave = batches[w : w + step]
            if batch_mode:
                results = client.score_batches(profile, wave, [[[] for _ in b] for b in wave])
            else:
                results = list(pool.map(_score, wave))
            for k, (batch, scored) in enumerate(zip(wave, results, strict=True)):
                n = w + k + 1
                written = 0
                unwritten = 0
                for row, sc in zip(batch, scored, strict=True):
                    # None : lot en échec / offre absente. « [heuristique] » :
                    # repli mock — n'arrive pas en failure_mode 'none', mais on
                    # n'écrit JAMAIS un score inventé, quoi qu'il arrive.
                    if sc is None or sc.reason.startswith("[heuristique]"):
                        continue
                    try:
                        write(row, sc)
                    except WriteError as exc:
                        unwritten += 1
                        report.write_failures += 1
                        if report.write_failures <= 3:
                            log(f"  ⚠ écriture impossible ({exc}) — ligne laissée sans score")
                        continue
                    written += 1
                    report.examples.append((row, sc))
                report.batches += 1
                report.scored += written
                elapsed = time.monotonic() - started
                if written == 0:
                    report.failed_batches += 1
                    consecutive += 1
                    what = "base injoignable" if unwritten else "échec LLM"
                    log(
                        f"  lot {n}/{len(batches)} — {what}, {len(batch)} offre(s) "
                        f"laissée(s) sans score ({consecutive} échec(s) d'affilée)"
                    )
                else:
                    consecutive = 0
                    report.left_unscored += len(batch) - written
                    log(
                        f"  lot {n}/{len(batches)} — {written}/{len(batch)} notée(s) · "
                        f"cumul {report.scored} · {elapsed:.0f} s"
                    )
                if consecutive >= max_failures:
                    report.stopped_early = True
                    break
            if report.stopped_early:
                break
    except KeyboardInterrupt:
        report.interrupted = True
    finally:
        pool.shutdown(wait=not report.interrupted, cancel_futures=True)
    return report


def make_writer(
    client, score_version: str | dict[str, str], ranker: ranking.Ranker
) -> Callable[[dict, llm.Scored], None]:
    """Écrit une note en base : la note d'intérêt de l'IA et sa correction par la
    faisabilité (`ranker`, le classement du compte), la version, le kind corrigé, l'espace.

    `score_version` : une version unique, ou la version PAR ESPACE (`space` →
    version) — la ligne reçoit alors celle de son espace (déduit du kind corrigé).

    Un timeout ou une coupure réseau (PostgREST, DNS) est retenté
    `_WRITE_RETRIES` fois avec répit ; au-delà, `WriteError` — la ligne reste
    NULL et sera renotée au prochain run plutôt que de faire tomber le run.
    """

    def write(row: dict, sc: llm.Scored) -> None:
        original = (row.get("kind") or "").strip()
        kind_raw = original if original in NON_CORRECTABLE_KINDS else (sc.kind or original)
        kind = KIND_ALIASES.get(kind_raw, kind_raw) or original
        space = SPACE_BY_KIND.get(kind, "program")
        version = score_version[space] if isinstance(score_version, dict) else score_version
        payload = {
            **ranker.reading(sc.score, sc.reason, row),
            "score_version": version,
            "kind": kind,
            "space": space,
        }
        for attempt in range(_WRITE_RETRIES):
            try:
                # Note → lecture du compte ; kind et espace corrigés → catalogue
                # (propriétaire seulement).
                db.update_offer(client, row["id"], payload)
                return
            except Exception as exc:  # noqa: BLE001 — réseau/PostgREST : on retente
                if attempt == _WRITE_RETRIES - 1:
                    raise WriteError(f"{type(exc).__name__}: {exc}") from exc
                time.sleep(_WRITE_BACKOFF * (attempt + 1))

    return write


# --------------------------------------------------------------------------- #
# Compte-rendu
# --------------------------------------------------------------------------- #
def _trunc(s: str | None, n: int) -> str:
    s = (s or "").replace("\n", " ").strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def print_examples(examples: list[tuple[dict, llm.Scored]], n: int) -> None:
    """Les `n` meilleures notes du run, puis la plus basse (contrôle du filtre)."""
    if not examples or n <= 0:
        return
    ranked = sorted(examples, key=lambda e: -e[1].score)
    shown = ranked[:n]
    if len(ranked) > n:
        shown.append(ranked[-1])
    print(f"\nExemples ({min(n, len(ranked))} meilleures notes du run"
          + (", puis la plus basse" if len(ranked) > n else "") + ") :")
    for row, sc in shown:
        print(
            f"  {sc.score:>3}  {sc.kind:<10}  {_trunc(row.get('title'), 44):<44}  "
            f"{_trunc(row.get('company'), 20):<20}  {_trunc(row.get('location'), 22):<22}"
        )
        print(f"       ↳ {_trunc(sc.reason, 96)}")


def summarize_movement(examples: list[tuple[dict, llm.Scored]]) -> str | None:
    """Comment les notes RENOTÉES ont bougé — None si aucune n'avait de score.

    Lignes à ancienne stratégie seulement (celles qui avaient déjà un score) :
    moyenne avant → après, hausses / baisses / inchangées, et le sort des
    anciens 90+ (combien le LLM confirme). Les anciens scores heuristiques
    sont comptés à part : c'est le repli qui gonflait le haut du classement.
    """
    # Note d'intérêt contre note d'intérêt : `score` porte en plus la correction de faisabilité.
    before_after = [(ranking.interest(row), sc.score) for row, sc in examples]
    moved = [
        (int(note), after, str(reason or "").startswith(llm.HEURISTIC_PREFIX))
        for (note, reason), after in before_after
        if note is not None
    ]
    if not moved:
        return None
    before = sum(b for b, _, _ in moved) / len(moved)
    after = sum(a for _, a, _ in moved) / len(moved)
    up = sum(1 for b, a, _ in moved if a > b)
    down = sum(1 for b, a, _ in moved if a < b)
    same = len(moved) - up - down
    top_before = [(b, a) for b, a, _ in moved if b >= 90]
    top_kept = sum(1 for _, a in top_before if a >= 90)
    heur = sum(1 for _, _, h in moved if h)
    lines = [
        f"Renotées : {len(moved)} (dont {heur} heuristique(s)) · "
        f"moyenne {before:.0f} → {after:.0f} · ↑ {up} · ↓ {down} · = {same}"
    ]
    if top_before:
        lines.append(
            f"  · anciens 90+ : {len(top_before)}, dont {top_kept} confirmé(s) à 90+ par le LLM"
        )
    return "\n".join(lines)


def _fmt_duration(seconds: float) -> str:
    m, s = divmod(int(seconds), 60)
    return f"{m} min {s:02d} s" if m else f"{s} s"


def main() -> None:
    # Progression visible même derrière `| tee` (stdout bloc-bufferisé sinon).
    sys.stdout.reconfigure(line_buffering=True)  # type: ignore[union-attr]
    # `.env` d'abord : KAIRO_LLM_BACKEND / KAIRO_LLM_MODEL y vivent en local.
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(
        description="Note les offres en base sans score ou notées avec une ancienne stratégie."
    )
    ap.add_argument(
        "--backend",
        default=None,
        choices=["mock"],
        help="tests seulement (mock) ; sinon le backend découle de l'utilisateur (routing.py)",
    )
    ap.add_argument("--model", default=llm.default_model())
    ap.add_argument(
        "--limit",
        type=int,
        default=int(os.environ.get("KAIRO_MAX_NEW_SCORES") or 400),
        help="max d'offres SANS score notées par run (KAIRO_MAX_NEW_SCORES ; 0 = illimité)",
    )
    ap.add_argument(
        "--max-stale",
        type=int,
        default=int(os.environ.get("KAIRO_MAX_RESCORE_STALE") or 100),
        help="max d'offres à ANCIENNE stratégie renotées par run (KAIRO_MAX_RESCORE_STALE)",
    )
    ap.add_argument(
        "--confirm-mass-rescore",
        action="store_true",
        help="lève le plafond --max-stale : renote TOUTES les offres à ancienne stratégie",
    )
    ap.add_argument(
        "--workers", type=int, default=3, help="lots notés en parallèle (défaut 3)"
    )
    ap.add_argument(
        "--max-failures",
        type=int,
        default=3,
        help="arrêt après N lots en échec d'affilée (backend indisponible)",
    )
    ap.add_argument(
        "--show", type=int, default=8, help="exemples de notes affichés en fin de run"
    )
    ap.add_argument(
        "--dry-run", action="store_true", help="plan + coût estimé, aucun appel LLM ni écriture"
    )
    ap.add_argument(
        "--space",
        choices=list(SPACES),
        default=None,
        help="ne considère que cet espace (ex. `job` : les postes salariés seuls)",
    )
    ap.add_argument(
        "--exclude-intern-titles",
        action="store_true",
        help="ne touche jamais aux titres « Stage / intern » (regex de score_diff.py)",
    )
    ap.add_argument(
        "--usage-json",
        default=None,
        help="écrit les compteurs du run (tokens, coût, notées, reste) — worker de la file",
    )
    args = ap.parse_args()
    started = time.monotonic()

    client = db.get_client()
    if not args.dry_run and not switches.is_on("ai_scoring", client):
        switches.say_off("ai_scoring", "rescore")
        return
    profile = db.merge_profile_from_db(client, load_profile())
    versions = score_versions(profile, args.model, "llm")
    # Notes d'un modèle précédent : toujours valables (un changement de modèle ne périme rien).
    also_valid = still_valid_versions(profile, args.model, "llm")

    # Backend résolu AVANT le plan (aucun appel réseau) : le message de coût en dépend.
    # failure_mode='none' : un échec LLM laisse la ligne en l'état (retentée plus tard).
    route = routing.resolve_for_user(model=args.model, failure_mode="none", override=args.backend)
    llm_client, llm_notes = route.client, route.notes
    llm_client.retries = 1  # un lot capricieux a droit à une seconde chance
    llm_client.auto_degrade = False  # l'arrêt est piloté ici (--max-failures)
    real_backend = not isinstance(llm_client, llm.MockClient)

    unscored, stale = fetch_candidates(
        client,
        versions,
        args.limit,
        args.max_stale,
        args.confirm_mass_rescore,
        space=args.space,
        exclude_intern_titles=args.exclude_intern_titles,
        also_valid=also_valid,
    )
    rows, notes = plan_rescore(
        unscored, stale, args.limit, args.max_stale, args.confirm_mass_rescore
    )
    cost = (
        f"≈ ${estimate_cost_usd(len(rows), args.model):.2f} avec {args.model}"
        if llm_client.billed
        else f"gratuit — {llm_client.mode}, modèle {args.model}"
    )
    print(
        f"▸ rescore : {len(unscored)} sans score, {len(stale)} à ancienne stratégie "
        f"→ {len(rows)} à noter ce run ({cost})"
    )
    for n in notes:
        print(f"  · {n}")
    for n in llm_notes:
        print(f"  · {n}")
    if not rows:
        print("Rien à noter — rien à faire.")
        llm.write_usage_json(
            args.usage_json, llm_client, scored=0, planned=0, remaining=0, nothing_to_do=True
        )
        return
    if args.dry_run:
        print("--dry-run : aucun appel LLM, aucune écriture.")
        return
    if not real_backend:
        print(
            "Aucun backend LLM réel disponible → rien à faire (aucun score inventé).\n"
            "  En local : KAIRO_LLM_BACKEND=claude-cli (ou --backend claude-cli) avec "
            "Claude Code installé et connecté.\n"
            "  En CI/prod : ANTHROPIC_API_KEY (--backend sdk)."
        )
        raise SystemExit(2)

    jobs.enable_batch_mode(llm_client, client)
    n_batches = (len(rows) + _BATCH - 1) // _BATCH
    workers = limiter.effective_workers(args.workers)
    print(
        f"▸ backend {llm_client.mode} · {n_batches} lot(s) de ≤{_BATCH}, "
        f"{workers} en parallèle{limiter.workers_note(args.workers, workers)} — "
        "Ctrl-C reprend au prochain run"
    )
    report = score_rows(
        rows,
        profile,
        llm_client,
        make_writer(client, versions, ranking.load(client, personal.user_of(client))),
        workers=workers,
        max_failures=args.max_failures,
    )

    st = llm_client.stats
    elapsed = _fmt_duration(time.monotonic() - started)
    cost_line = (
        f"coût ${st.cost_usd:.4f}"
        if llm_client.billed
        else f"coût nominal ${st.cost_usd:.2f} (abonnement Claude Code, non facturé)"
    )
    routing.record_usage_env(route, "rescore", items=report.scored)  # jobs sdk seulement
    print(
        f"\nTerminé : {report.scored}/{len(rows)} notée(s) en {elapsed} · "
        f"{report.batches} lot(s) dont {report.failed_batches} en échec · {cost_line}"
    )
    if report.left_unscored:
        print(
            f"  · {report.left_unscored} offre(s) absentes des réponses — "
            "retentées au prochain run"
        )
    if report.write_failures:
        print(
            f"  ⚠ {report.write_failures} score(s) obtenu(s) mais non écrit(s) (base "
            "injoignable) — lignes laissées sans score, retentées au prochain run"
        )
    if report.interrupted:
        print(
            "  · interrompu (Ctrl-C) — les lignes déjà notées sont en base, "
            "relance pour reprendre"
        )
    if report.stopped_early:
        print(
            f"  ⚠ arrêt après {args.max_failures} lot(s) en échec d'affilée — backend "
            "indisponible ? Relance plus tard, rien n'a été inventé."
        )
    for e in list(dict.fromkeys(st.errors))[:3]:  # dédoublonnées, 3 max
        print(f"  ⚠ {e}")
    movement = summarize_movement(report.examples)
    if movement:
        print(movement)
    print_examples(report.examples, args.show)

    remaining = count_unscored(client)
    if remaining is not None:
        print(
            f"\nReste en base : {remaining} offre(s) sans score"
            + (" → relance la même commande pour continuer." if remaining else " — backlog à jour.")
        )
    # Stale restantes (au-delà de cette passe) : le VRAI compte en base, pas la page lue.
    stale_left = count_stale(
        client,
        versions,
        space=args.space,
        exclude_intern_titles=args.exclude_intern_titles,
        also_valid=also_valid,
    )
    if stale_left is None:
        renoted = sum(1 for r, _ in report.examples if r.get("score") is not None)
        stale_left = max(0, len(stale) - renoted)
    llm.write_usage_json(
        args.usage_json,
        llm_client,
        scored=report.scored,
        planned=len(rows),
        remaining=(remaining or 0) + stale_left,
        failed_batches=report.failed_batches,
        stopped_early=report.stopped_early,
        nothing_to_do=False,
    )
    sys.stdout.flush()
    if report.interrupted:
        os._exit(130)  # n'attend pas les appels CLI encore en vol
    if report.stopped_early:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
