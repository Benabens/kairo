"""Passes planifiées de Kairo, hors de GitHub Actions (docs/CRONS.md).

    uv run python cron.py daily      # scan quotidien (service Railway kairo-scan, 06:00 UTC)
    uv run python cron.py season     # passe « saison » (service kairo-season, 5 fois par jour)
    uv run python cron.py digest     # résumé du jour (service kairo-digest, 08:15 UTC)
    KAIRO_CRON_PASS=daily python cron.py   # forme de l'image Docker.cron

Les services cron de Railway et les workflows de secours (scrape.yml, season.yml, lancés à
la main seulement) appellent ce même script : l'enchaînement des étapes n'est écrit qu'ici.
Il reprend les règles des anciens workflows (`Pass`), y ajoute un délai (Railway ne coupe
jamais un cron) et une alerte e-mail quand la passe échoue (GitHub écrivait à Ben, Railway
ne le fait pas).
"""

from __future__ import annotations

import argparse
import contextlib
import os
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import NamedTuple

import ops_sentry

HERE = Path(__file__).resolve().parent
MIN = 60


@dataclass(frozen=True)
class Step:
    """Une étape : un script du dossier scraper et ses arguments."""

    argv: tuple[str, ...]

    @property
    def key(self) -> str:
        """Le script et sa sous-commande s'il en a une (« offers_health.py head »), sans les
        options : le nom de l'étape dans le journal et dans l'alerte."""
        script, *rest = self.argv
        return f"{script} {rest[0]}" if rest and not rest[0].startswith("-") else script


@dataclass(frozen=True)
class Outcome:
    status: str  # "ok" | "failed" | "timeout" | "skipped" | "late" (délai de la passe dépassé)
    # (et « interrupted » dans le rapport d'une passe arrêtée de l'extérieur)
    outputs: dict[str, str] = field(default_factory=dict)


RunStep = Callable[[Step, float], Outcome]
Notify = Callable[[str, str, str], None]  # (objet, texte, html) : email_owner


def run_step(step: Step, timeout: float) -> Outcome:
    """Lance l'étape avec l'interpréteur courant (celui du venv, comme `uv run python`), dans le
    dossier scraper, sa sortie mêlée au journal. Délai dépassé : son groupe de processus est
    arrêté (SIGTERM, puis SIGKILL). Ses sorties `nom=valeur` écrites dans $GITHUB_OUTPUT
    (run.py : `new`) reviennent dans `Outcome.outputs`."""
    print(f"\n▶ {' '.join(step.argv)}", flush=True)
    started = time.monotonic()
    with tempfile.NamedTemporaryFile("r", encoding="utf-8", suffix=".out") as out:
        env = {**os.environ, "GITHUB_OUTPUT": out.name}
        # Un script passe par ops_sentry.py : ses exceptions non rattrapées partent vers Sentry.
        wrap = ["ops_sentry.py"] if step.argv[0].endswith(".py") else []
        proc = subprocess.Popen(
            [sys.executable, *wrap, *step.argv], cwd=HERE, env=env, start_new_session=True
        )
        try:
            status = "ok" if proc.wait(timeout=timeout) == 0 else "failed"
        except subprocess.TimeoutExpired:
            _stop(proc)
            status = "timeout"
        except BaseException:  # Ctrl-C, SIGTERM de la passe : l'étape ne lui survit pas
            _stop(proc)
            raise
        outputs = dict(line.rstrip("\n").split("=", 1) for line in out if "=" in line)
    mark = {"ok": "✓", "failed": "✗", "timeout": "⏱"}[status]
    print(f"{mark} {step.key} — {status}, {time.monotonic() - started:.0f} s", flush=True)
    return Outcome(status, outputs)


def _stop(proc: subprocess.Popen) -> None:
    """SIGTERM au groupe, 10 s pour finir proprement, puis SIGKILL à ce qui reste."""
    for sig, grace in ((signal.SIGTERM, 10), (signal.SIGKILL, 5)):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            return
        with contextlib.suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=grace)


class Pass:
    """Les règles des workflows : une étape en échec fait sauter les suivantes, sauf celles
    marquées `always` (le `!cancelled()` de GitHub) ; une étape `tolerated` (le
    `continue-on-error`) peut échouer sans rien faire sauter ni rougir la passe.

    Et une règle que GitHub tenait pour nous : la passe a un délai (`deadline`, secondes).
    Railway ne coupe jamais un cron, et saute les suivants tant qu'il tourne : chaque étape
    reçoit au plus ce qui reste, et passé le délai plus rien ne démarre (la passe rougit)."""

    def __init__(
        self, run_step: RunStep, *, deadline: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._run_step = run_step
        self._clock = clock
        self._end = clock() + deadline
        self.failures: list[tuple[str, str]] = []  # (étape, issue) qui rougissent la passe
        self.current: str | None = None  # l'étape en cours, pour dire où la passe s'est arrêtée

    @property
    def failed(self) -> bool:
        return bool(self.failures)

    def step(
        self, *argv: str, timeout: float, always: bool = False, tolerated: bool = False
    ) -> Outcome:
        step = Step(argv)
        if self.failed and not always:
            return Outcome("skipped")
        left = self._end - self._clock()
        if left <= 0:
            self.failures.append((step.key, "late"))
            return Outcome("late")
        self.current = step.key
        outcome = self._run_step(step, min(timeout, left))
        self.current = None
        if outcome.status != "ok" and not tolerated:
            self.failures.append((step.key, outcome.status))
        return outcome


ENQUEUE = ("llm_enqueue.py", "rescore", "--if-unscored", "--reason", "scan")


def daily(p: Pass, *, trigger: str = "cron", mass_rescore: bool = False) -> None:
    """Scan quotidien : sources → règles → Supabase → offres mortes → classement. Le résumé du
    jour part ensuite, à heure fixe (`digest`).
    Aucun appel à une IA : le propriétaire est noté sur son Mac (file `llm_job`), les autres
    comptes par le worker Railway (docs/LLM-ROUTING.md)."""
    # Registre des sources (docs/SOURCES.md) : fichier, demandes de suivi, ajouts à la main.
    p.step("registry_jobs.py", "before-scan", timeout=5 * MIN, tolerated=True)
    p.step("run.py", timeout=85 * MIN)  # 25 à 70 min mesurées en octobre
    p.step("score.py", "--backend", "none", timeout=10 * MIN)
    p.step("ingest.py", "--trigger", trigger, timeout=15 * MIN)
    # Compétences demandées (migration 242) : les offres que le déclencheur n'a pas lues (avant la
    # 242, dictionnaire changé). Tout en base, sans IA ; sans la 242, rien à faire.
    p.step("skill_demand.py", "refresh", timeout=5 * MIN, tolerated=True)
    # Programmes de recherche (docs/recherche/RAPPORT.md) : leurs pages officielles, une
    # requête chacune par le client poli ; une page nouvelle ou changée est enfilée pour la
    # lecture du propriétaire (job `research_read`). Aucune IA ici.
    p.step("research_programs.py", "sync", timeout=10 * MIN, tolerated=True)
    # Garde-fou : des pages attendent sans lecture depuis 3 jours, ou un job `research_read`
    # est coincé (worker du Mac éteint) → alerte Sentry (docs/OBSERVABILITY.md). Rien à lire : muet.
    p.step("research_watch.py", timeout=2 * MIN, tolerated=True)
    # La file à candidater (migration 199) : les noms d'une même firme et les règles lues dans
    # les annonces du jour (plafonds 111, délais 151), sans IA ; la lecture des pages carrières
    # par le modèle est enfilée pour le propriétaire (job `apply_policy_read`).
    p.step("apply_policy.py", "sync", "--apply", timeout=5 * MIN, tolerated=True)
    p.step("apply_policy.py", "enqueue", timeout=2 * MIN, tolerated=True)
    # Offres mortes (docs/offers-health/RAPPORT.md), avant le classement : une offre retirée ne
    # remonte ni dans l'Inbox ni dans une alerte. Deux étapes : la tête des comptes est
    # interrogée même si la lecture des boards a échoué.
    p.step("offers_health.py", "boards", timeout=10 * MIN, tolerated=True)
    p.step("offers_health.py", "head", timeout=10 * MIN, tolerated=True)
    # Le propriétaire vient de la base (kairo_owner_id) ; base coupée : enfilement sauté (exit 0).
    stale = ("--max-stale", "100000") if mass_rescore else ()
    p.step(*ENQUEUE, *stale, timeout=2 * MIN, tolerated=True)
    # Classement de tous les comptes (docs/RANKING.md) : même après un échec, un scan partiel
    # reste à classer et un profil modifié depuis la veille doit être rattrapé.
    p.step("rerank.py", "--all", "--scheduled", timeout=10 * MIN, always=True)


def season(p: Pass, *, trigger: str = "cron") -> None:
    """Passe « saison » (docs/SOURCES.md § 13) : les pages `season: true` du registre, pour
    qu'un stage qui s'ouvre soit vu le jour même dans l'Inbox. Aucun e-mail : le résumé part
    une fois par jour, à heure fixe (`digest`), pour tous les comptes."""
    # Les listes, puis le détail des seules annonces que le catalogue ne tient pas ; `new`.
    collect = p.step("run.py", "--only", "season", timeout=10 * MIN)
    if collect.outputs.get("new") != "0":
        p.step("score.py", "--backend", "none", timeout=5 * MIN)
        p.step("ingest.py", "--trigger", trigger, timeout=5 * MIN)
        p.step(*ENQUEUE, timeout=2 * MIN, tolerated=True)
    # Le compte du scan seulement ; le scan quotidien recalcule tous les comptes. Sans annonce
    # relue ni doublon déplacé, ses lectures ne sont pas relues (--if-changed, egress).
    p.step(
        "rerank.py", "--stale-facts", "--if-changed", "--scheduled", timeout=5 * MIN, always=True
    )


def digest(p: Pass) -> None:
    """Résumé du jour (docs/EMAIL.md) : UN e-mail par compte qui l'a demandé, à heure fixe
    (08:15 UTC), après la fin garantie du scan quotidien. Il ne lit aucun site. Même règle que
    l'alerte d'avant : il part après un classement RÉUSSI de tous les comptes (doublons du jour
    élus, notes corrigées par la faisabilité), qu'il refait lui-même (sans IA) au lieu de dépendre
    de l'heure de fin du scan ; classement raté → rien ne part, les offres du jour partent le
    lendemain, encore récentes (fenêtre de 48 h d'`alerts.py`), et la passe rougit. Le relevé du
    quota Supabase (`quota_guard.py`) puis l'instantané de l'administration (`admin_daily.py`)
    ferment la passe, quoi qu'il soit arrivé avant."""
    rerank = p.step("rerank.py", "--all", "--scheduled", timeout=10 * MIN)
    if rerank.status == "ok":
        p.step("alerts.py", timeout=8 * MIN, always=True)
    # Garde-fou du quota Supabase (docs/egress.md § Garde-fou) : usage estimé par les journaux (API
    # de gestion v1), alertes 50/80 %, mode sobre. Toujours, base en panne comprise : c'est là qu'il
    # sert. 6 min : base en 402, tout le cycle se relit (une requête par jour, 429 vite).
    p.step("quota_guard.py", timeout=6 * MIN, always=True)
    # Instantané de l'administration (`admin_daily`, migration 245) : après le relevé, dont il lit
    # le ratio. Toléré : un instantané manqué laisse un trou d'un jour dans les variations.
    p.step("admin_daily.py", timeout=2 * MIN, always=True, tolerated=True)


# Délais : le scan quotidien (06:00 UTC) finit à 08:00 au plus tard, avant le résumé du jour
# (08:15, 20 min au plus) et la première passe saison (08:23) même si Railway démarre avec
# quelques minutes de retard ; une passe saison
# (20 min) finit bien avant la suivante, 3 h plus tard. Deux passes à la fois doubleraient le
# débit vers un site : ce sont ces délais qui les séparent, sans verrou partagé (les horaires
# sont ceux de docs/CRONS.md, réglés sur Railway ; test_cron.py vérifie qu'ils se tiennent).
class Plan(NamedTuple):
    steps: Callable[..., None]
    title: str
    deadline: float  # secondes


PASSES = {
    "daily": Plan(daily, "le scan quotidien", 120 * MIN),
    "season": Plan(season, "la passe saison", 20 * MIN),
    "digest": Plan(digest, "le résumé du jour", 20 * MIN),
}
SAID = {
    "failed": "en échec",
    "timeout": "délai dépassé",
    "late": "pas lancée (délai de la passe)",
    "interrupted": "interrompue (arrêt du service)",
}


def run(
    name: str,
    run_step: RunStep,
    *,
    notify: Notify,
    clock: Callable[[], float] = time.monotonic,
    **options,
) -> int:
    """Joue la passe `name` ; 0 si elle est verte, 1 sinon (et `notify` est appelé une fois)."""
    plan = PASSES[name]
    p = Pass(run_step, deadline=plan.deadline, clock=clock)
    try:
        plan.steps(p, **options)
    except BaseException:
        # Arrêt demandé (SIGTERM d'un redéploiement, Ctrl-C) : la passe s'arrête, mais le dit.
        p.failures.append((p.current or name, "interrupted"))
        _report(plan.title, p, notify)
        raise
    if not p.failed:
        print(f"\n✓ {plan.title} : vert", flush=True)
        return 0
    _report(plan.title, p, notify)
    return 1


def _report(title: str, p: Pass, notify: Notify) -> None:
    lines = "\n".join(f"  · {key} : {SAID.get(status, status)}" for key, status in p.failures)
    print(f"\n✗ {title} : rouge\n{lines}", flush=True)
    from notify.ops import Item, ops_mail, railway_button

    mail = ops_mail(
        f"Échec : {title}",
        title=f"{title[0].upper()}{title[1:]} a échoué",
        why="La passe s'est arrêtée en rouge : les étapes ci-dessous n'ont pas abouti.",
        items=[Item(key, (SAID.get(status, status),)) for key, status in p.failures],
        button=railway_button(),
        note="La passe suivante repart toute seule à son heure (docs/CRONS.md).",
    )
    notify(mail.subject, mail.text, mail.html)


def email_owner(subject: str, text: str, html: str | None = None) -> bool:
    """Alerte d'échec par Resend (RESEND_API_KEY, KAIRO_ALERT_TO), expéditeur « Kairo (ops) »
    (KAIRO_OPS_FROM, à défaut KAIRO_ALERT_FROM). Sans clé : le journal seul. Ne lève jamais :
    une alerte ratée ne change pas l'issue de la passe ; rend True si l'e-mail est parti."""
    import httpx

    from notify.ops import ops_from
    from notify.render import RESEND_API

    key, to = os.environ.get("RESEND_API_KEY"), os.environ.get("KAIRO_ALERT_TO")
    if not (key and to):
        print("Pas de RESEND_API_KEY / KAIRO_ALERT_TO : échec dit dans le journal seulement.")
        return False
    try:
        httpx.post(
            RESEND_API,
            timeout=20,
            headers={"Authorization": f"Bearer {key}"},
            json={
                "from": ops_from(),
                "to": [to],
                "subject": subject,
                "text": text,
                **({"html": html} if html else {}),
            },
        ).raise_for_status()
        print("Alerte d'échec envoyée.")
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"Alerte d'échec non envoyée — {type(exc).__name__}")
        return False


def scan_switch_on() -> bool:
    """L'interrupteur « scan » (migration 236, docs/SWITCHES.md) ; allumé si la base ne répond
    pas — la passe dira elle-même ce qui ne va pas."""
    import switches

    try:
        import db

        client = db.get_client()
    except Exception:  # noqa: BLE001 — variables absentes, base injoignable : on ne coupe rien
        client = None
    return switches.is_on("scan", client)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("name", nargs="?", choices=sorted(PASSES),
                    default=os.environ.get("KAIRO_CRON_PASS") or None,
                    help="passe à jouer (défaut : $KAIRO_CRON_PASS)")
    ap.add_argument("--trigger", choices=["cron", "manual"], default="cron",
                    help="journal des scans : lancé par le cron ou à la main")
    ap.add_argument("--mass-rescore", action="store_true",
                    help="scan quotidien : enfiler un rattrapage sans plafond d'anciennes notes")
    args = ap.parse_args(argv)
    if not args.name:
        ap.error("passe absente : daily, season ou digest (argument, ou KAIRO_CRON_PASS)")
    # Arrêt demandé (Railway, GitHub, kill) : l'étape en cours est arrêtée avec la passe.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    ops_sentry.init(f"kairo-{args.name}")
    # Le résumé du jour n'écrit aucun journal de scan : il n'a pas de déclencheur à dire.
    options = {} if args.name == "digest" else {"trigger": args.trigger}
    if args.name == "daily":
        options["mass_rescore"] = args.mass_rescore
    elif args.mass_rescore:
        ap.error("--mass-rescore ne vaut que pour le scan quotidien")
    # Scan coupé : la passe ne lit aucun site et reste verte (aucune alerte d'échec).
    if args.name in ("daily", "season") and not scan_switch_on():
        import switches

        switches.say_off("scan", PASSES[args.name].title)
        return 0
    try:
        return run(args.name, run_step, notify=email_owner, **options)
    finally:
        ops_sentry.flush()


if __name__ == "__main__":
    raise SystemExit(main())
