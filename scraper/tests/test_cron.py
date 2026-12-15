"""Passes planifiées hors de GitHub Actions (cron.py) : les règles des anciens workflows.

`scrape.yml` et `season.yml` enchaînaient des étapes avec trois règles : une étape en échec
fait sauter les suivantes, sauf le classement (`!cancelled()`) ; les alertes ne partent que
si le classement a réussi ; une étape « tolérée » (`continue-on-error`) ne rougit jamais la
passe. Railway n'a pas ces règles : c'est cron.py qui les porte, et ces tests les tiennent.
"""

from __future__ import annotations

import time
from pathlib import Path

import pytest

import cron


def scripted(results: dict[str, str] | None = None, outputs: dict[str, dict] | None = None):
    """Exécuteur factice : chaque étape est reconnue par son script et sa sous-commande, son
    issue est celle demandée, « ok » sinon."""
    results, outputs = results or {}, outputs or {}
    calls: list[str] = []

    def run_step(step: cron.Step, timeout: float) -> cron.Outcome:
        key = step.key
        calls.append(key)
        return cron.Outcome(results.get(key, "ok"), outputs.get(key, {}))

    return run_step, calls


def test_daily_runs_every_step_in_order_and_exits_zero() -> None:
    run_step, calls = scripted()
    assert cron.run("daily", run_step, notify=lambda *_: None) == 0
    assert calls == [
        "registry_jobs.py before-scan",
        "run.py",
        "score.py",
        "ingest.py",
        "skill_demand.py refresh",
        "research_programs.py sync",
        "research_watch.py",
        "apply_policy.py sync",
        "apply_policy.py enqueue",
        "offers_health.py boards",
        "offers_health.py head",
        "llm_enqueue.py rescore",
        "rerank.py",
    ]


def test_a_failed_scan_skips_the_ingestion_but_still_ranks() -> None:
    # `!cancelled()` : un scan partiel reste à classer, et un profil modifié depuis la veille
    # doit être rattrapé.
    run_step, calls = scripted({"run.py": "failed"})
    assert cron.run("daily", run_step, notify=lambda *_: None) == 1
    assert calls == ["registry_jobs.py before-scan", "run.py", "rerank.py"]


def test_no_pass_but_digest_sends_the_daily_email() -> None:
    # Un e-mail par jour à heure fixe, pour tous les comptes (e-mails v2, 24/11/2026) : ni le
    # scan ni les passes saison n'écrivent plus, le résumé est sa propre passe.
    for name in ("daily", "season"):
        run_step, calls = scripted(outputs={"run.py": {"new": "3"}})
        cron.run(name, run_step, notify=lambda *_: None)
        assert "alerts.py" not in calls, name
    run_step, calls = scripted()
    assert cron.run("digest", run_step, notify=lambda *_: None) == 0
    assert calls == ["rerank.py", "alerts.py", "quota_guard.py", "admin_daily.py"]


def test_a_failed_ranking_sends_no_daily_email() -> None:
    # Règle de l'alerte gardée : rien ne part sur un classement raté (doublons non élus, notes
    # brutes) ; les offres du jour partent le lendemain, et la passe rougit.
    run_step, calls = scripted({"rerank.py": "failed"})
    sent: list[tuple[str, str, str]] = []
    assert cron.run("digest", run_step, notify=lambda *m: sent.append(m)) == 1
    # Le relevé du quota tourne quand même (docs/egress.md § Garde-fou) : jamais l'e-mail.
    assert calls == ["rerank.py", "quota_guard.py", "admin_daily.py"]
    assert sent and sent[0][0] == "Échec : le résumé du jour"


def test_a_failed_quota_reading_turns_the_digest_red_after_the_email() -> None:
    # Relevé impossible (jeton refusé, forme changée) : le résumé est parti, la passe rougit et
    # l'e-mail d'échec nomme l'étape.
    run_step, calls = scripted({"quota_guard.py": "failed"})
    sent: list[tuple[str, str, str]] = []
    assert cron.run("digest", run_step, notify=lambda *m: sent.append(m)) == 1
    assert calls == ["rerank.py", "alerts.py", "quota_guard.py", "admin_daily.py"]
    assert "quota_guard.py" in sent[0][1]


def test_the_admin_snapshot_closes_the_digest_without_turning_it_red() -> None:
    # Instantané de l'administration (admin_daily, migration 245) : après le relevé du quota, qu'il
    # lit ; raté (base en panne, 245 pas encore appliquée), la passe reste verte.
    run_step, calls = scripted({"admin_daily.py": "failed"})
    assert cron.run("digest", run_step, notify=lambda *_: None) == 0
    assert calls[-2:] == ["quota_guard.py", "admin_daily.py"]


def test_tolerated_steps_never_turn_the_daily_scan_red() -> None:
    # Registre, offres mortes, enfilement : `continue-on-error` dans scrape.yml.
    tolerated = ["registry_jobs.py before-scan", "offers_health.py boards", "offers_health.py head",
                 "llm_enqueue.py rescore", "research_programs.py sync", "research_watch.py", "apply_policy.py sync",
                 "apply_policy.py enqueue", "skill_demand.py refresh"]
    run_step, calls = scripted(dict.fromkeys(tolerated, "failed"))
    assert cron.run("daily", run_step, notify=lambda *_: None) == 0
    assert calls[-1] == "rerank.py"
    assert "ingest.py" in calls


def test_season_with_new_postings_scores_ingests_then_ranks() -> None:
    run_step, calls = scripted(outputs={"run.py": {"new": "3"}})
    assert cron.run("season", run_step, notify=lambda *_: None) == 0
    assert calls == ["run.py", "score.py", "ingest.py", "llm_enqueue.py rescore", "rerank.py"]


def test_season_with_nothing_new_only_ranks() -> None:
    run_step, calls = scripted(outputs={"run.py": {"new": "0"}})
    assert cron.run("season", run_step, notify=lambda *_: None) == 0
    assert calls == ["run.py", "rerank.py"]


def test_a_red_pass_sends_one_failure_alert_naming_the_steps() -> None:
    # GitHub écrivait à Ben quand un run planifié rougissait ; Railway ne le fait pas.
    sent: list[tuple[str, str, str]] = []
    run_step, _ = scripted({"run.py": "timeout", "rerank.py": "failed"})
    cron.run("daily", run_step, notify=lambda *a: sent.append(a))
    assert len(sent) == 1
    subject, text, html = sent[0]
    assert subject == "Échec : le scan quotidien"
    assert "run.py\n  délai dépassé" in text
    assert "rerank.py\n  en échec" in text
    assert "score.py" not in text  # sautée, pas en échec
    # Le gabarit commun des e-mails techniques : les étapes, un bouton vers les journaux.
    assert "délai dépassé" in html and "Ouvrir les journaux Railway" in html
    assert "{{" not in html


def test_a_green_pass_sends_nothing_even_after_a_tolerated_failure() -> None:
    sent: list[tuple[str, str]] = []
    run_step, _ = scripted({"offers_health.py head": "failed"})
    cron.run("daily", run_step, notify=lambda *a: sent.append(a))
    assert sent == []



def test_an_interrupted_pass_still_alerts_then_stops() -> None:
    # Railway arrête le service (redéploiement pendant le scan) : SIGTERM, la passe s'arrête là.
    # Sans alerte, la journée serait perdue sans que personne le sache.
    sent: list[tuple[str, str]] = []

    def run_step(step: cron.Step, timeout: float) -> cron.Outcome:
        if step.key == "run.py":
            raise SystemExit(143)
        return cron.Outcome("ok")

    with pytest.raises(SystemExit):
        cron.run("daily", run_step, notify=lambda *a: sent.append(a))
    assert len(sent) == 1
    assert "run.py\n  interrompue" in sent[0][1]

class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def test_past_its_deadline_a_pass_starts_nothing_more_and_is_red() -> None:
    # Railway ne coupe jamais un cron et saute les suivants tant qu'il tourne : la passe doit
    # finir d'elle-même. Le scan quotidien s'arrête avant la première passe saison (08:23).
    clock, calls, sent = Clock(), [], []

    def run_step(step: cron.Step, timeout: float) -> cron.Outcome:
        calls.append(step.key)
        if step.key == "run.py":
            clock.now += 121 * 60
        return cron.Outcome("ok")

    assert cron.run("daily", run_step, notify=lambda *a: sent.append(a), clock=clock) == 1
    assert calls == ["registry_jobs.py before-scan", "run.py"]
    assert "rerank.py\n  pas lancée" in sent[0][1]


def test_a_step_never_gets_more_time_than_what_is_left_of_the_pass() -> None:
    clock, timeouts = Clock(), {}

    def run_step(step: cron.Step, timeout: float) -> cron.Outcome:
        timeouts[step.key] = timeout
        if step.key == "run.py":
            clock.now += 115 * 60  # il reste 5 minutes sur 120
        return cron.Outcome("ok")

    cron.run("daily", run_step, notify=lambda *_: None, clock=clock)
    assert timeouts["registry_jobs.py before-scan"] == 5 * 60  # son propre délai
    assert timeouts["score.py"] == 5 * 60


# Le vrai lanceur : un sous-processus Python, comme `uv run python <script>` dans les workflows.


def test_the_runner_reads_the_outputs_a_script_writes_for_the_workflow() -> None:
    # run.py écrit `new=<n>` dans $GITHUB_OUTPUT (tell_workflow) : la passe saison le lit.
    code = "import os; open(os.environ['GITHUB_OUTPUT'], 'a').write('new=4\\n')"
    outcome = cron.run_step(cron.Step(("-c", code)), 30)
    assert outcome == cron.Outcome("ok", {"new": "4"})


def test_the_runner_reports_a_non_zero_exit_as_a_failure() -> None:
    outcome = cron.run_step(cron.Step(("-c", "raise SystemExit(3)")), 30)
    assert outcome.status == "failed"


def test_the_runner_kills_a_step_that_outlives_its_timeout() -> None:
    started = time.monotonic()
    outcome = cron.run_step(cron.Step(("-c", "import time; time.sleep(60)")), 1)
    assert outcome.status == "timeout"
    assert time.monotonic() - started < 15


# Les horaires que Cowork règle sur Railway sont ceux de docs/CRONS.md ; les délais de cron.py
# doivent les séparer (c'était la garde « jamais en même temps que le scan » de season.yml).

CRONS_DOC = Path(__file__).resolve().parents[2] / "docs" / "CRONS.md"


def scheduled_minutes(service: str) -> list[int]:
    """Minutes de la journée (UTC) où le service démarre, lues dans le tableau de CRONS.md
    (forme « M H[,H…] * * * »)."""
    row = next(line for line in CRONS_DOC.read_text("utf-8").splitlines()
               if line.startswith(f"| `{service}` |"))
    expr = next(cell.strip(" `") for cell in row.split("|") if cell.strip().endswith("* * *`"))
    minute, hours = expr.split()[:2]
    return sorted(int(h) * 60 + int(minute) for h in hours.split(","))


def test_the_documented_schedules_never_overlap_given_the_pass_deadlines() -> None:
    day = 24 * 60
    daily = scheduled_minutes("kairo-scan")
    season = scheduled_minutes("kairo-season")
    digest = scheduled_minutes("kairo-digest")
    assert daily == [6 * 60] and season == [8 * 60 + 23 + 180 * i for i in range(5)]
    assert digest == [8 * 60 + 15]
    # Railway lance « à quelques minutes près » : un quart d'heure de marge entre deux passes.
    margin = 15
    daily_end = daily[0] + cron.PASSES["daily"].deadline / 60
    season_len = cron.PASSES["season"].deadline / 60
    assert daily_end + margin <= season[0]
    # Le résumé suit la fin garantie du scan, avec la même marge ; il ne lit aucun site, il peut
    # donc chevaucher le début de la première passe saison.
    assert daily_end + margin <= digest[0]
    for start, following in zip(season, season[1:] + [daily[0] + day], strict=True):
        assert start + season_len + margin <= following


def test_a_cut_scan_switch_skips_the_scan_and_the_season_but_not_the_digest(monkeypatch) -> None:
    played: list[str] = []
    monkeypatch.setattr(cron, "scan_switch_on", lambda: False)
    monkeypatch.setattr(cron, "run", lambda name, *_a, **_k: played.append(name) or 0)
    assert cron.main(["daily"]) == 0
    assert cron.main(["season"]) == 0
    assert cron.main(["digest"]) == 0
    assert played == ["digest"]
