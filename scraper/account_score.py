"""Notation des offres pour UN compte non propriétaire (lancement public, chantier 2).

    uv run python account_score.py --limit 40                  # worker sdk (KAIRO_USER_EMAIL posé)
    uv run python account_score.py --user a@b.c --limit 5 --backend mock --dry-run

Jamais tout le catalogue : les règles du profil du compte (gratuites) écartent et classent
les offres visibles de lui, l'IA ne lit que les `--limit` premières (budget décidé par le
worker : `routing.score_budget`). Lecture par la vue `my_opportunity` (ce que CE compte peut
voir, avec sa lecture), écriture par `personal.write` (docs/TENANCY.md § 4-5) ; le catalogue
n'est jamais modifié.

Sorties : 0 = terminé ; 75 = lot Message Batches soumis, pas encore fini (le worker
repassera, la sélection est gardée dans le registre du job).
"""

from __future__ import annotations

import argparse
import os
import signal
import sys
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from dotenv import load_dotenv

import db
import personal
from scoring import account, jobs, llm, plans, ranking, routing
from scoring.batches import BatchPending
from scoring.eligibility import RESEARCH_KIND
from scoring.jobs import EX_PENDING

ROOT = Path(__file__).resolve().parent
WINDOW_DAYS = 60
_PAGE = 1000
_BATCH = 20
# `signals` : les faits de l'annonce (pays, langue, niveau), pour faire lire d'abord à l'IA
# ce qui est faisable pour le compte et corriger la note dès son écriture.
_LIGHT = (
    "id,title,company,location,kind,space,scraped_at,deadline,score_version,signals,duplicate_of"
)
_FULL = "id,title,company,location,kind,space,description,signals,added_by"

Writer = Callable[[str, list[dict]], None]


@dataclass(slots=True)
class Report:
    candidates: int = 0
    dropped_by_rules: int = 0
    selected: int = 0
    scored: int = 0
    failed_batches: int = 0
    notes: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- #
# Lectures — le client agit pour le compte (`db.get_client(acting_for=…)`) : la vue
# `my_opportunity` ne rend que ce qu'il peut voir, avec SA lecture.
# --------------------------------------------------------------------------- #
def _pages(build: Callable[[], object]) -> list[dict]:
    rows: list[dict] = []
    while True:
        page = build().range(len(rows), len(rows) + _PAGE - 1).execute().data
        rows += page
        if len(page) < _PAGE:
            return rows


def load_profile(client, user_id: str) -> dict:
    rows = (
        client.table("profile")
        .select(
            "headline,keywords,exclude_keywords,locations,study_level,earliest_start,"
            "max_full_time_months,onboarded_at"
        )
        .eq("user_id", user_id)
        .limit(1)
        .execute()
        .data
    )
    return account.profile_from_row(rows[0] if rows else None)


def fetch_unread(
    client, valid: set[str], today: date, window_days: int = WINDOW_DAYS
) -> list[dict]:
    """Offres visibles du compte qui valent d'être lues : vues depuis `window_days`,
    échéance non passée, sans note encore valable (`valid` : versions de son profil ACTUEL,
    quel que soit le modèle qui a noté), et pas cachées derrière la même annonce d'une autre
    source."""
    since = datetime.combine(today, datetime.min.time(), UTC) - timedelta(days=window_days)
    rows = _pages(
        lambda: (
            client.table(personal.VIEW)
            .select(_LIGHT)
            .gte("scraped_at", since.isoformat())
            .order("id")
        )
    )
    # Un programme de recherche est permanent au catalogue (registre, relu chaque jour) : il
    # reste à lire quel que soit l'âge de son premier passage (docs/recherche/RAPPORT.md).
    seen = {r["id"] for r in rows}
    rows += [
        r
        for r in _pages(
            lambda: client.table(personal.VIEW).select(_LIGHT).eq("kind", RESEARCH_KIND).order("id")
        )
        if r["id"] not in seen
    ]
    return [
        r
        for r in rows
        if r.get("score_version") not in valid
        and not r.get("duplicate_of")
        and r.get("kind") != personal.UNSCORED_KIND
        and (not r.get("deadline") or str(r["deadline"])[:10] >= str(today))
    ]


def fetch_full(client, ids: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for i in range(0, len(ids), 100):
        chunk = ids[i : i + 100]
        for row in client.table(personal.VIEW).select(_FULL).in_("id", chunk).execute().data:
            out[row["id"]] = row
    return out


# --------------------------------------------------------------------------- #
# Sélection gardée dans le registre du job (reprise d'un lot Message Batches)
# --------------------------------------------------------------------------- #
class SelectionLedger:
    """Registre du lot + la sélection d'offres qui l'a produit. Sans elle, une reprise
    re-sélectionnerait d'autres offres : le lot payé serait jeté et un second soumis."""

    def __init__(self, inner) -> None:
        self.inner = inner
        self.selection: list[dict] | None = None
        # Version de note du profil AU MOMENT de la soumission : un profil modifié pendant
        # que le lot tourne ne doit pas faire passer ces notes pour celles du nouveau profil.
        self.version: str | None = None

    def get(self) -> dict | None:
        return self.inner.get()

    def set(self, state: dict | None) -> None:
        if state is not None and self.selection is not None:
            state = {**state, "selection": self.selection, "version": self.version}
        self.inner.set(state)

    def pending(self) -> tuple[list[dict], str] | None:
        """(sélection, version de note) du lot déjà soumis, s'il y en a un."""
        state = self.inner.get() or {}
        if state.get("batch_id") and state.get("selection") and state.get("version"):
            return list(state["selection"]), str(state["version"])
        return None


# --------------------------------------------------------------------------- #
# Run
# --------------------------------------------------------------------------- #
def select(client, profile: dict, valid: set[str], limit: int, today: date, report, seeker=None):
    """[{id, rule_action, rule_flags}] : la tête du classement des règles, hors déjà notées."""
    kept, dropped = account.rank(fetch_unread(client, valid, today), profile, seeker)
    report.candidates = len(kept)
    report.dropped_by_rules = len(dropped)
    return [
        {"id": r.offer["id"], "rule_action": r.rule.action, "rule_flags": list(r.rule.flags)}
        for r in kept[: max(0, limit)]
    ]


def run(
    client,
    llm_client: llm.LLMClient,
    user_id: str,
    limit: int,
    write: Writer,
    *,
    ledger: SelectionLedger | None = None,
    today: date | None = None,
    workers: int = 2,
    log: Callable[[str], None] = print,
    report: Report | None = None,
) -> Report:
    """`report` (facultatif) est rempli au fil de l'eau : l'appelant sait ce qui a été écrit
    même si la passe s'interrompt."""
    today = today or date.today()
    report = report if report is not None else Report()
    profile = load_profile(client, user_id)
    version = account.score_version(profile, llm_client.model)
    llm_client.prompt_builder = account.build_prompt
    llm_client.postprocess = lambda sc: sc  # le plafond « poste salarié » est celui de Ben
    # Le classement du compte : la note de l'IA part avec sa correction par la faisabilité.
    ranker = ranking.load(client, user_id)

    pending = ledger.pending() if ledger else None
    if pending:
        selection, version = pending
        log(f"  · reprise du lot en cours ({len(selection)} offres déjà sélectionnées)")
    else:
        valid = account.valid_versions(profile, llm_client.model)
        selection = select(client, profile, valid, limit, today, report, ranker.seeker)
        log(
            f"  {report.candidates} offre(s) à lire après les règles du profil "
            f"({report.dropped_by_rules} écartée(s) sans appel) — l'IA en lit {len(selection)}"
        )
    full = fetch_full(client, [s["id"] for s in selection]) if selection else {}
    gone = {s["id"] for s in selection if s["id"] not in full}
    if pending:
        # Lot DÉJÀ soumis, donc payé : sa composition ne bouge plus, même si une offre a
        # disparu depuis (offre privée supprimée par le compte, source refermée). Sinon les
        # identifiants des requêtes changeraient et un SECOND lot partirait à la place du
        # premier, jamais relu — autant de fois que le compte supprimerait une offre.
        picked = [(s, full.get(s["id"]) or {"id": s["id"]}) for s in selection]
    else:
        selection = [s for s in selection if s["id"] not in gone]
        picked = [(s, full[s["id"]]) for s in selection]
    report.selected = len(selection)
    if not selection:
        return report
    if ledger:
        ledger.selection, ledger.version = selection, version

    batches = [picked[i : i + _BATCH] for i in range(0, len(picked), _BATCH)]
    offers = [[o for _, o in b] for b in batches]
    flags = [[[] for _ in b] for b in batches]
    if llm_client.batch_mode:
        results = llm_client.score_batches(profile, offers, flags)  # BatchPending remonte
    else:
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            results = list(
                pool.map(
                    lambda b: llm_client.score_batch(profile, b[0], b[1]),
                    zip(offers, flags, strict=True),
                )
            )
    for batch, scored in zip(batches, results, strict=True):
        rows = [
            {
                "opportunity_id": sel["id"],
                **ranker.reading(sc.score, sc.reason, offer),
                "score_version": version,
                "rule_action": sel["rule_action"],
                "rule_flags": sel["rule_flags"],
            }
            for (sel, offer), sc in zip(batch, scored, strict=True)
            # None : lot en échec. « [heuristique] » : repli mock — jamais écrit.
            # `gone` : offre disparue pendant que le lot tournait — plus rien à noter.
            if sc is not None
            and not sc.reason.startswith("[heuristique]")
            and sel["id"] not in gone
        ]
        if not rows:
            report.failed_batches += 1
            continue
        write(user_id, rows)
        report.scored += len(rows)
    return report


def main() -> None:
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Note les meilleures offres d'UN compte (sdk).")
    ap.add_argument("--user", default=None, help="email du compte (défaut : KAIRO_USER_EMAIL)")
    ap.add_argument("--limit", type=int, required=True, help="offres lues par l'IA, au plus")
    ap.add_argument("--usage-kind", default="score", choices=["score", plans.ONBOARDING_KIND])
    ap.add_argument("--backend", default=None, choices=["mock"], help="tests : aucun appel")
    ap.add_argument("--dry-run", action="store_true", help="sélectionne et note, n'écrit rien")
    ap.add_argument("--usage-json", default=None, help="compteurs du run (worker de la file)")
    args = ap.parse_args()

    email = (args.user or os.environ.get("KAIRO_USER_EMAIL") or "").strip().lower()
    if not email or routing.is_owner(email):
        raise SystemExit("account_score.py note un compte NON propriétaire (--user).")
    try:
        route = routing.resolve_for_user(email, failure_mode="none", override=args.backend)
    except (routing.BackendUnavailable, routing.RoutingError) as exc:
        print(f"✗ {exc}", file=sys.stderr)
        raise SystemExit(2) from exc
    user_id = routing.user_id_for(db.get_client(), email)
    if not user_id:
        raise SystemExit(f"compte inconnu : {email}")
    # Client qui agit POUR ce compte : sans cela la vue rendrait la lecture du propriétaire.
    client = db.get_client(acting_for=user_id)

    ledger = None
    if jobs.enable_batch_mode(route.client, client):
        ledger = SelectionLedger(route.client.batch_runner.ledger)
        route.client.batch_runner.ledger = ledger
    write: Writer = (
        (lambda _u, _r: None)
        if args.dry_run
        else (lambda uid, rows: personal.write(client, rows, user_id=uid))
    )
    # Lancé à la main, sans le worker : les plafonds de dépense valent quand même.
    if route.backend == routing.SDK:
        try:
            routing.check_quota(
                client, user_id, plans.estimate_usd("score", args.limit, batch=ledger is not None)
            )
        except routing.QuotaExceeded as exc:
            print(f"✗ {exc}", file=sys.stderr)
            raise SystemExit(2) from exc
    # Arrêt du worker (SIGTERM) : sortir par le chemin normal, pour que l'usage déjà payé
    # soit journalisé (`finally`) — sinon la première notation serait offerte deux fois.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    # Passe trop longue : même sortie, AVANT que le worker ne la tue (SIGKILL, sans `finally`).
    soft = int(os.environ.get("KAIRO_PASS_SOFT_TIMEOUT_S") or 0)
    if soft > 0 and hasattr(signal, "SIGALRM"):
        signal.signal(signal.SIGALRM, lambda *_: sys.exit(143))
        signal.alarm(soft)
    report = Report()
    try:
        run(client, route.client, user_id, args.limit, write, ledger=ledger, report=report)
    except account.ProfileIncomplete as exc:
        print(f"Rien à noter : {exc}.")
        llm.write_usage_json(args.usage_json, route.client, scored=0, nothing_to_do=True)
        return
    except BatchPending as exc:
        print(f"Lot en cours : {exc}")
        raise SystemExit(EX_PENDING) from exc
    finally:
        # Tout appel payé est journalisé, que la passe finisse ou non (sans appel : rien).
        routing.record_usage_env(route, kind=args.usage_kind, items=report.scored)
    llm.write_usage_json(
        args.usage_json,
        route.client,
        planned=report.selected,
        scored=report.scored,
        remaining=max(0, report.candidates - report.scored),
        nothing_to_do=True,
    )
    print(
        f"Terminé : {report.scored}/{report.selected} offre(s) notée(s) pour {email} "
        f"({route.client.stats.cost_usd:.4f} $)."
    )
    if report.selected and not report.scored:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
