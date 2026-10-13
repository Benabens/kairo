"""Copilote, jalon S1 — le worker : une tâche `resolve` de la file → le dossier en base.

Faux client Supabase en mémoire (tests/fakes.py) ; le formulaire est celui de Pinterest
7838577 (schéma de l'API + relevé réel du script de page). Aucun réseau, aucun modèle.
"""

from __future__ import annotations

import contextlib
import copy
import io
import json
import tempfile
import unittest
from unittest import mock

import copilot_worker as worker
from tests.fakes import FakeDb
from tests.test_apply_pinterest import BANK, PROFILE, SCHEMAS
from tests.test_copilot_resolve import AUTH, STATE, SURVEY

USER, RUN, APP, OPP = "user-owner", "run-1", "app-1", "opp-1"
FORM = "https://boards.greenhouse.io/embed/job_app?for=pinterest&token=7838577"


def store(**application) -> dict:
    return {
        "copilot_run": [
            {
                "id": RUN,
                "user_id": USER,
                "application_id": APP,
                "survey": copy.deepcopy(SURVEY),
                "form_url": FORM,
                "state": "resolving",
            }
        ],
        "application": [
            {
                "id": APP,
                "user_id": USER,
                "opportunity_id": OPP,
                "status": "saved",
                "apply_status": None,
                "dossier": None,
                "dossier_hash": None,
                "approved_at": None,
                "updated_at": "2026-10-07T10:00:00+00:00",
                **application,
            }
        ],
        "my_opportunity": [
            {
                "id": OPP,
                "title": "Software Engineering Intern",
                "company": "Pinterest",
                "location": "San Francisco, CA, US",
                "url": "https://job-boards.greenhouse.io/pinterest/jobs/7838577",
                "source": "ats:greenhouse:pinterest",
                "fit_verdict": None,
                "fit_gaps": [],
            }
        ],
        "application_event": [],
    }


class NetworkDb(FakeDb):
    """Comme le réseau : une LECTURE rend une copie des lignes (le faux client de base les
    rend par référence, ce qui masquerait une écriture faite à partir d'une copie périmée)."""

    def table(self, name):
        table = super().table(name)
        execute = table.execute

        def copied():
            result = execute()
            if table._update is None:
                result.data = copy.deepcopy(result.data)
            return result

        table.execute = copied
        return table


TASK = {"id": "task-1", "user_id": USER, "run_id": RUN, "kind": "resolve", "input": {"step": 0}}


def handle(db: FakeDb, *, logs: list[str] | None = None, fetch=None, task=TASK, profile=PROFILE):
    return worker.handle(
        db,
        task,
        profile=profile,
        bank=BANK,
        llm=None,
        fetch=fetch or (lambda _token, job_id: SCHEMAS[job_id]),
        # Aucun test ne sort sur le réseau : les listes d'un board se passent à la main.
        fetch_education=lambda _token, _names: None,
        log=(logs if logs is not None else []).append,
    )


def fields(db: FakeDb) -> dict[str, dict]:
    return {f["key"]: f for f in db.store["application"][0]["dossier"]["fields"]}


class ResolveTaskTests(unittest.TestCase):
    def test_the_dossier_is_written_with_what_the_page_needs(self) -> None:
        db = FakeDb(store())
        result = handle(db)
        row = db.store["application"][0]
        self.assertIn(row["apply_status"], ("drafted", "ready"))
        self.assertEqual(row["dossier"]["job"]["gh_id"], "7838577")
        f = fields(db)
        self.assertEqual(
            (f["first_name"]["value"], f["first_name"]["survey_key"]), ("Test", "first_name")
        )
        self.assertEqual(f[STATE]["widget"], "react_select")
        # Résultat de la tâche : des comptes, et si l'API a répondu.
        self.assertEqual(result["api"], True)
        self.assertEqual(result["fields"], len([x for x in f.values() if x["kind"] != "hidden"]))
        self.assertNotIn("Test", json.dumps(result))

    def test_what_ben_corrects_while_the_brain_works_is_not_lost(self) -> None:
        db = NetworkDb(store())
        handle(db)  # premier dossier
        row = db.store["application"][0]

        def ben_edits_meanwhile(_token, job_id):
            # Pendant que le worker interroge l'API, Ben corrige un champ dans le panneau :
            # la ligne est REMPLACÉE en base (la copie lue par le worker est périmée).
            fresh = copy.deepcopy(row["dossier"])
            for f in fresh["fields"]:
                if f["key"] == STATE:
                    f.update(value="Kansas", edited=True, edited_at="2026-10-07T10:01:00+00:00")
            row.update(dossier=fresh, updated_at="2026-10-07T10:01:00+00:00")
            return SCHEMAS[job_id]

        handle(db, fetch=ben_edits_meanwhile)
        self.assertEqual(
            (fields(db)[STATE]["value"], fields(db)[STATE]["edited"]), ("Kansas", True)
        )

    def test_the_form_open_in_the_tab_must_be_the_one_of_the_dossier(self) -> None:
        db = FakeDb(store())
        handle(db)
        before = copy.deepcopy(db.store["application"][0]["dossier"])
        db.store["copilot_run"][0]["form_url"] = FORM.replace("7838577", "8138034")
        with self.assertRaises(worker.TaskError) as caught:
            handle(db)
        self.assertEqual(caught.exception.code, "form_mismatch")
        self.assertEqual(db.store["application"][0]["dossier"], before)

    def test_same_job_number_on_another_board_is_another_form(self) -> None:
        # Un formulaire d'une AUTRE entreprise qui porterait le même numéro d'annonce (l'adresse
        # est choisie par qui publie la page) ne reçoit jamais le dossier de celle-ci.
        db = FakeDb(store())
        handle(db)
        before = copy.deepcopy(db.store["application"][0]["dossier"])
        db.store["copilot_run"][0]["form_url"] = FORM.replace("for=pinterest", "for=attackerco")
        with self.assertRaises(worker.TaskError) as caught:
            handle(db)
        self.assertEqual(caught.exception.code, "form_mismatch")
        self.assertEqual(db.store["application"][0]["dossier"], before)

    def test_a_first_dossier_is_never_built_for_another_board_than_the_offer(self) -> None:
        db = FakeDb(store())
        db.store["copilot_run"][0]["form_url"] = FORM.replace("for=pinterest", "for=attackerco")
        with self.assertRaises(worker.TaskError) as caught:
            handle(db)
        self.assertEqual(caught.exception.code, "form_mismatch")
        self.assertIsNone(db.store["application"][0]["dossier"])

    def test_an_unreachable_api_falls_back_on_the_page(self) -> None:
        def down(_token, _job_id):
            raise OSError("réseau coupé")

        db = FakeDb(store())
        result = handle(db, fetch=down)
        self.assertEqual(result["api"], False)
        self.assertEqual(fields(db)["first_name"]["value"], "Test")

    def test_someone_elses_run_does_not_exist(self) -> None:
        db = FakeDb(store())
        with self.assertRaises(worker.TaskError) as caught:
            handle(db, task={**TASK, "user_id": "user-alice"})
        self.assertEqual(caught.exception.code, "not_found")
        self.assertIsNone(db.store["application"][0]["dossier"])

    def test_only_resolve_exists_in_s1(self) -> None:
        with self.assertRaises(worker.TaskError) as caught:
            handle(FakeDb(store()), task={**TASK, "kind": "draft"})
        self.assertEqual(caught.exception.code, "unsupported")

    def test_the_journal_never_carries_an_answer(self) -> None:
        logs: list[str] = []
        db = FakeDb(store())
        handle(db, logs=logs)
        text = "\n".join(logs)
        self.assertIn("Pinterest", text)
        answers = [fields(db)[AUTH]["value"], "t@example.com", "+33 7 00 00 00 00", "Candidat"]
        self.assertTrue(all(answers))
        for answer in answers:
            self.assertNotIn(answer, text)
        for sensitive in ("I don't wish to answer", "Decline to self-identify"):
            self.assertNotIn(sensitive, text)


CONSENT = "page:gdpr_demographic_data_consent_given"
TEN = [
    "truthfulness",
    "privacy_notice",
    "data_processing",
    "data_retention",
    "talent_pool",
    "marketing",
    "background_check",
    "criminal_record",
    "sanctions",
    "non_compete",
]


class ConsentRulesTests(unittest.TestCase):
    """Le worker lit les règles de cases de consentement du COMPTE de la tâche (083), et
    d'aucun autre ; sans règle — ou sans la table — il ne coche jamais rien."""

    def with_rules(self, user: str, choice: str = "check") -> dict:
        return store() | {
            "attestation_choice": [{"user_id": user, "type": t, "choice": choice} for t in TEN],
            "attestation_wording": [],
        }

    def test_the_rules_of_the_account_tick_its_consent_box(self) -> None:
        db = FakeDb(self.with_rules(USER))
        handle(db)
        box = fields(db)[CONSENT]
        self.assertIs(box["value"], True)
        self.assertEqual(box["source"], "rule:data_processing")
        self.assertEqual(box["attestation"]["rule"], "check")

    def test_the_rules_of_another_account_are_never_used(self) -> None:
        db = FakeDb(self.with_rules("user-alice"))
        handle(db)
        box = fields(db)[CONSENT]
        self.assertIsNot(box["value"], True)
        self.assertEqual(box["attestation"]["ask"], "no_rule")

    def test_no_line_no_tick(self) -> None:
        db = FakeDb(store() | {"attestation_choice": [], "attestation_wording": []})
        handle(db)
        self.assertIsNot(fields(db)[CONSENT]["value"], True)

    def test_a_base_without_the_tables_never_ticks_and_never_crashes(self) -> None:
        # Migration 083 pas encore appliquée : PostgREST ne connaît pas la table.
        class Missing(Exception):
            code = "PGRST205"

        class Before083(FakeDb):
            def table(self, name):
                if name.startswith("attestation_"):
                    raise Missing(name)
                return super().table(name)

        db = Before083(store())
        handle(db)
        self.assertIsNot(fields(db)[CONSENT]["value"], True)

    def test_another_failure_reading_the_rules_is_not_swallowed(self) -> None:
        # Une panne n'est pas « pas de règle » : la tâche échoue, elle sera rejouée.
        class Down(FakeDb):
            def table(self, name):
                if name.startswith("attestation_"):
                    raise RuntimeError("réseau")
                return super().table(name)

        with self.assertRaises(RuntimeError):
            handle(Down(store()))

    def test_a_wording_the_person_filed_reaches_the_brain(self) -> None:
        from apply import attestation as att

        label = next(
            q["label"]
            for q in SURVEY["questions"]
            if q["key"] == "gdpr_demographic_data_consent_given"
        )
        rows = self.with_rules(USER)
        # Elle a rangé CETTE formulation « à l'envers » : sa lecture passe avant la règle du code.
        rows["attestation_wording"] = [
            {
                "user_id": USER,
                "fingerprint": att.fingerprint(label),
                "type": "data_processing",
                "checked_means": "refuse",
            },
            {
                "user_id": "user-alice",
                "fingerprint": att.fingerprint(label),
                "type": "marketing",
                "checked_means": "accept",
            },
        ]
        db = FakeDb(rows)
        handle(db)
        box = fields(db)[CONSENT]
        self.assertIs(box["value"], False)
        self.assertEqual(
            box["attestation"], {"types": ["data_processing"], "rule": "check", "sense": "refuse"}
        )


class FillAllTests(unittest.TestCase):
    """« Que ça remplisse tout » (09/10), vu du worker : sur le vrai formulaire du premier
    essai, il va chercher les listes du bloc « Education » du board et fait lire au modèle, une
    fois, les faits du profil qu'aucune option ne dit tels quels (13/10 : jamais sans fait)."""

    def setUp(self) -> None:
        from tests import test_copilot_fill_all as hrt

        self.hrt = hrt
        worker._EDUCATION.clear()
        self.addCleanup(worker._EDUCATION.clear)
        rows = store()
        rows["copilot_run"][0].update(survey=copy.deepcopy(hrt.SURVEY), form_url=hrt.URL)
        rows["my_opportunity"][0].update(
            title="Data Scientist Intern - 2027",
            company="Hudson River Trading",
            location="London, United Kingdom; New York, NY, United States",
            url="https://www.hudsonrivertrading.com/hrt-job/data-scientist-intern-2027/?gh_jid=8257369",
            source="ats:greenhouse:wehrtyou",
        )
        self.rows = rows
        self.asked: list[tuple] = []

    def lists(self, token, names):
        self.asked.append((token, list(names)))
        return {**self.hrt.LISTS, "schools": ["Ecole Polytechnique Fédérale de Lausanne"]}

    def run_task(self, db, *, llm=None, fetch=None, lists=None, profile=None):
        return worker.handle(
            db,
            TASK,
            profile=profile or self.hrt.profile(),
            bank=BANK,
            llm=llm,
            fetch=fetch or (lambda _token, _job: self.hrt.SCHEMA),
            fetch_education=lists or self.lists,
            log=[].append,
        )

    def test_the_education_block_is_filled_from_the_lists_of_the_board(self) -> None:
        db = FakeDb(self.rows)
        self.run_task(db)
        f = fields(db)
        self.assertEqual(
            self.asked, [("wehrtyou", ["EPFL", "Ecole Polytechnique Fédérale de Lausanne"])]
        )
        # L'école : le libellé exact de la liste du board ; son sigle reste une variante.
        self.assertEqual(f["page:school--0"]["value"], "Ecole Polytechnique Fédérale de Lausanne")
        self.assertIn("EPFL", f["page:school--0"]["hints"]["variants"])
        self.assertEqual(f["page:degree--0"]["value"], "Bachelor's Degree")
        self.assertEqual(
            (f["page:start-year--0"]["value"], f["page:end-year--0"]["value"]), ("2024", "2028")
        )

    def test_the_lists_are_read_once_per_board_and_never_without_the_block(self) -> None:
        db = FakeDb(self.rows)
        self.run_task(db)
        self.run_task(db)  # relevé suivant du même formulaire
        self.assertEqual(len(self.asked), 1)
        other = FakeDb(store())  # ce relevé de Pinterest ne porte pas de bloc « Education »
        worker.handle(
            other,
            TASK,
            profile=PROFILE,
            bank=BANK,
            llm=None,
            fetch=lambda _token, job_id: SCHEMAS[job_id],
            fetch_education=self.lists,
            log=[].append,
        )
        self.assertEqual(len(self.asked), 1)

    def test_lists_out_of_reach_never_stop_the_task(self) -> None:
        def down(_token, _names):
            raise OSError("réseau")

        db = FakeDb(self.rows)
        self.run_task(db, lists=down)
        f = fields(db)
        self.assertEqual(
            (f["page:school--0"]["value"], f["page:degree--0"]["value"]),
            ("EPFL", "Bachelor's Degree"),
        )

    def test_the_model_is_asked_once_even_when_the_dossier_moves_under_the_worker(self) -> None:
        db = NetworkDb(self.rows)
        model = self.hrt.Model(self.hrt.READINGS)
        row = db.store["application"][0]
        moved = []

        def someone_writes_meanwhile(_token, _job):
            # Entre la lecture du dossier et son écriture, la ligne change (autre onglet).
            if not moved:
                moved.append(True)
                row["updated_at"] = "2026-10-09T11:21:00+00:00"
            return self.hrt.SCHEMA

        self.run_task(db, llm=model, fetch=someone_writes_meanwhile, profile=self.hrt.told())
        self.assertEqual(len(model.prompts), 1)
        f = fields(db)
        self.assertEqual(
            (f[self.hrt.HOW_HEARD]["value"], f[self.hrt.HOW_HEARD]["source"]),
            ("Word of Mouth", "llm:choice"),
        )
        self.assertEqual(
            f[self.hrt.HOW_HEARD]["advice"]["choices"], [{"label": "Other", "value": "Other"}]
        )

    def test_what_the_account_answered_on_another_application_is_reused(self) -> None:
        # Même question, même liste, sur une autre candidature du MÊME compte : même réponse,
        # sans rappeler le modèle pour elle. Le dossier d'un autre compte n'est jamais lu.
        from apply import copilot as brain
        from apply.planner import Planner

        elsewhere = brain.resolve(
            Planner(self.hrt.profile(), {}, llm=None),
            survey=self.hrt.SURVEY,
            schema=self.hrt.SCHEMA,
            token="wehrtyou",
            job_id="8052083",
            url=self.hrt.URL,
            education=self.hrt.LISTS,
        )
        stranger = copy.deepcopy(elsewhere)
        for mine, office in ((elsewhere, "London"), (stranger, "Singapore")):
            for f in mine["fields"]:
                if f["key"] == self.hrt.OFFICE:
                    f.update(kind="choice", value=office, edited=True)
        row = {"opportunity_id": "opp-x", "status": "saved", "apply_status": None}
        self.rows["application"] += [
            {
                "id": "app-2",
                "user_id": USER,
                "dossier": elsewhere,
                "updated_at": "2026-10-08",
                **row,
            },
            {
                "id": "app-3",
                "user_id": "user-bob",
                "dossier": stranger,
                "updated_at": "2026-10-09",
                **row,
            },
        ]
        db = FakeDb(self.rows)
        model = self.hrt.Model({"": ("Other", "x", [])})
        self.run_task(db, llm=model)
        f = fields(db)
        # Sa réponse sur l'autre candidature — jamais celle de l'autre compte (« Singapore »).
        self.assertEqual(
            (f[self.hrt.OFFICE]["value"], f[self.hrt.OFFICE]["source"]), ("London", "memory")
        )
        asked = {q["question"] for batch in model.asked for q in batch}
        self.assertNotIn(f[self.hrt.OFFICE]["label"], asked)

    def test_what_the_account_retained_is_read_and_answers_without_asking(self) -> None:
        # « Retenir pour mes prochaines candidatures » : les lignes de CE compte seulement.
        mine = {
            "label": "When did you first hear about HRT?",
            "value": "University Program",
            "scope": "Hudson River Trading",
            "options": None,
            "profile_key": None,
            "updated_at": "2026-10-13T15:00:00+00:00",
        }
        month = {
            "label": "End date month",
            "value": "July",
            "scope": "",
            "options": ["June", "July"],
            "profile_key": "education.graduation_month",
            "updated_at": "2026-10-13T15:01:00+00:00",
        }
        theirs = {**mine, "value": "High School", "updated_at": "2026-10-13T16:00:00+00:00"}
        self.rows["copilot_answer"] = [
            {"user_id": USER, **mine},
            {"user_id": USER, **month},
            {"user_id": "user-bob", **theirs},
        ]
        db = FakeDb(self.rows)
        self.run_task(db)
        f = fields(db)
        when = f[self.hrt.WHEN_HEARD]
        self.assertEqual((when["value"], when["source"]), ("University Program", "retained"))
        # Le mois retenu complète le profil : le bloc « Education » et la date qui en découle.
        self.assertEqual(f["page:end-month--0"]["value"], "July")
        self.assertEqual(f[self.hrt.FULL_TIME]["value"], "August 2028")

    def test_without_the_table_of_retained_answers_the_form_is_filled_all_the_same(self) -> None:
        # Migration 116 pas encore appliquée : rien de retenu, rien de cassé.
        class NoTable(FakeDb):
            def table(self, name: str):
                if name == "copilot_answer":
                    raise RuntimeError("PGRST205")
                return super().table(name)

        db = NoTable(self.rows)
        self.run_task(db)
        self.assertEqual(fields(db)["first_name"]["value"], "Test")

    def test_the_journal_and_the_task_result_carry_no_answer(self) -> None:
        logs: list[str] = []
        db = FakeDb(self.rows)
        result = worker.handle(
            db,
            TASK,
            profile=self.hrt.told(gpa="5.4", gpa_scale=6),
            bank=BANK,
            llm=self.hrt.Model(self.hrt.READINGS),
            fetch=lambda _t, _j: self.hrt.SCHEMA,
            fetch_education=self.lists,
            log=logs.append,
        )
        out = json.dumps(result) + " ".join(logs)
        for answer in (
            "Word of Mouth",
            "Europe",
            "Un ami",
            "4.26",
            "5.4",
            "Bachelor",
            "EPFL",
            "Polytechnique",
        ):
            self.assertNotIn(answer, out, answer)
        self.assertEqual(result["fields"], 36)
        # 36 moins : CV et lettre (pas de document ici), GitHub, lycée et handicap (absents de ce
        # profil de test), prénom d'usage, quatre facultatifs sans objet, l'accusé de lecture —
        # et, depuis le 13/10, ce qui n'est plus deviné : les deux mois d'études, la date à plein
        # temps qui en dépend, quand elle a connu l'entreprise, son bureau préféré ; et, depuis le
        # 13/10 au soir, la discipline, qu'un modèle ne lit plus.
        self.assertEqual(result["resolved"], 19)


class _Queue:
    """La file, vue du worker : `copilot_task_claim` rend une tâche à la fois, puis rien."""

    def __init__(self, *tasks: dict) -> None:
        self.waiting, self.claims, self.updates = list(tasks), [], []

    def rpc(self, name: str, params: dict):
        self.claims.append((name, params))
        return self

    def execute(self):
        return mock.Mock(data=[self.waiting.pop(0)] if self.waiting else [])

    def table(self, name: str):
        queue = self

        class _Update:
            def update(self, values: dict):
                self.values = values
                return self

            def eq(self, column: str, value: str):
                queue.updates.append((name, column, value, self.values))
                return mock.Mock(execute=lambda: None)

        return _Update()


class QueueLoopTests(unittest.TestCase):
    """Une passe du worker sur la file : ce que la tâche garde de chaque issue."""

    def one_pass(self, handle) -> tuple[_Queue, list[str], list]:
        queue, logs, served = _Queue(dict(TASK)), [], []

        def client_for(user):
            served.append(user)
            return queue if user is None else FakeDb(store())

        with (
            mock.patch.object(worker.prof, "load_profile", lambda: copy.deepcopy(PROFILE)),
            mock.patch.object(worker, "handle", handle),
        ):
            done = worker.run_once(
                client_for,
                "claude-cli",
                "mac:claude-cli",
                account=worker.local_account(BANK, None),
                log=logs.append,
            )
        self.assertEqual(done, 1)
        return queue, logs, served

    def test_a_task_is_claimed_for_this_backend_served_for_its_account_and_closed(self) -> None:
        queue, _logs, served = self.one_pass(lambda *_a, **_k: {"fields": 3})
        claim = ("copilot_task_claim", {"p_backend": "claude-cli", "p_worker": "mac:claude-cli"})
        self.assertEqual(queue.claims[0], claim)
        # Le client de la file, puis celui du COMPTE de la tâche — jamais un autre.
        self.assertEqual(served, [None, USER])
        ((table, column, value, fields),) = queue.updates
        self.assertEqual((table, column, value), ("copilot_task", "id", TASK["id"]))
        self.assertEqual(
            (fields["status"], fields["result"], fields["message"]), ("done", {"fields": 3}, None)
        )
        self.assertTrue(fields["finished_at"])

    def test_a_refusal_is_kept_with_its_code(self) -> None:
        def refuse(*_a, **_k):
            raise worker.TaskError(
                "form_mismatch", "Le formulaire ouvert n'est pas celui du dossier."
            )

        queue, _logs, _served = self.one_pass(refuse)
        fields = queue.updates[0][3]
        self.assertEqual(fields["status"], "failed")
        self.assertTrue(fields["message"].startswith("form_mismatch"))

    def test_an_unexpected_error_never_carries_its_message(self) -> None:
        # Le message d'une exception peut citer une réponse : ni dans la tâche, ni au journal.
        def crash(*_a, **_k):
            raise ValueError("Citizenship: marque-espionne")

        queue, logs, _served = self.one_pass(crash)
        fields = queue.updates[0][3]
        self.assertEqual((fields["status"], fields["message"]), ("failed", "error : ValueError"))
        self.assertNotIn("marque-espionne", json.dumps(fields) + " ".join(logs))


class CommandLineTests(unittest.TestCase):
    """La commande elle-même, telle que la personne la lance (mode d'emploi, étapes 2 et 4) :
    aucun autre test n'entrait dans `main()` — elle plantait avant de lire ses options."""

    def run_main(
        self, *argv: str, profile=PROFILE, owner: str = "ada.martin@example.org"
    ) -> tuple[str, list]:
        passes: list = []

        def run_once(_client_for, backend, _worker, *, account, stranded=None, log=print):
            # Le Mac du propriétaire ne reprend JAMAIS les tâches d'un autre worker : la bascule
            # « règles seules » (`mac_fallback`) n'existe que sur le worker du cloud.
            self.assertIsNone(stranded)
            served = account(None, {})  # le compte que la passe donnerait à une tâche
            passes.append((backend, served.bank, served.llm))
            return 0

        out = io.StringIO()
        with (
            mock.patch("sys.argv", ["copilot_worker.py", *argv]),
            mock.patch.object(worker, "load_dotenv", lambda *_a, **_k: None),
            mock.patch.object(worker.routing, "owner_email", lambda: owner),
            mock.patch.object(worker.prof, "load_profile", lambda: copy.deepcopy(profile)),
            mock.patch.object(worker.prof, "load_answer_bank", lambda: BANK),
            mock.patch.object(worker, "run_once", run_once),
            mock.patch.object(worker.db, "get_client", lambda *_a: object()),
            contextlib.redirect_stdout(out),
        ):
            worker.main()
        return out.getvalue(), passes

    def test_check_reads_the_local_profile_and_does_nothing_else(self) -> None:
        out, passes = self.run_main("--check")
        self.assertIn("Profil admis", out)
        self.assertEqual(passes, [])

    def test_check_also_says_whether_the_owner_is_known(self) -> None:
        """Incident du 13/10 : `--check` disait « Profil admis », puis le worker plantait au
        lancement (RoutingError) — lancé depuis un checkout sans `app/.env.local`, il ne savait
        pas qui est le propriétaire. La vérification le dit désormais, sans jamais l'adresse."""
        out, _passes = self.run_main("--check")
        self.assertIn("Propriétaire reconnu", out)
        self.assertNotIn("ada.martin", out)
        for missing in ("", worker.OWNER_PLACEHOLDER):
            with self.assertRaises(SystemExit) as stop:
                self.run_main("--check", owner=missing)
            self.assertIn("ALLOWED_EMAIL", str(stop.exception))

    def test_without_a_known_owner_the_worker_stops_with_a_sentence_not_a_traceback(self) -> None:
        with self.assertRaises(SystemExit) as stop:
            self.run_main("--once", owner="")
        self.assertIn("Propriétaire inconnu", str(stop.exception))
        # Sans modèle, il n'a pas besoin de savoir pour qui router : les règles seules servent.
        _out, passes = self.run_main("--once", "--no-llm", owner="")
        self.assertEqual(len(passes), 1)

    def test_check_admits_a_profile_with_grades_coursework_and_availability_limit(self) -> None:
        richer = copy.deepcopy(PROFILE)
        richer.setdefault("education", {}).update(gpa="5.4 / 6", coursework=["Algorithms"])
        richer.setdefault("availability", {})["max_full_time_months"] = 6
        out, _passes = self.run_main("--check", profile=richer)
        self.assertIn("Profil admis", out)
        # Le journal nomme des clés, jamais une valeur.
        self.assertNotIn("5.4", out)

    def test_one_pass_serves_the_owner_backend_by_default(self) -> None:
        out, passes = self.run_main("--once", "--no-llm")
        self.assertEqual([(b, llm) for b, _bank, llm in passes], [("claude-cli", None)])
        self.assertIn("claude-cli", out)

    def test_free_texts_go_through_the_owner_route(self) -> None:
        # Le routage réel, sans appel : le client du propriétaire arrive jusqu'à la passe.
        route = worker.routing.resolve_for_user(user_email="ben@example.org", override="mock")
        with mock.patch.object(worker.routing, "resolve_for_user", lambda **_k: route):
            _out, passes = self.run_main("--once")
        self.assertIs(passes[0][2], route.client)

    def test_no_route_for_the_owner_means_the_raw_bank_not_a_crash(self) -> None:
        def unavailable(**_k):
            raise worker.routing.BackendUnavailable("claude introuvable")

        with mock.patch.object(worker.routing, "resolve_for_user", unavailable):
            out, passes = self.run_main("--once")
        self.assertIsNone(passes[0][2])
        self.assertIn("banque brute", out)

    def test_the_owner_is_never_billed(self) -> None:
        # Le compte du propriétaire : son abonnement, aucun budget à tenir, rien à compter.
        _out, passes = self.run_main("--once", "--no-llm")
        account = worker.local_account(BANK, None)
        with mock.patch.object(worker.prof, "load_profile", lambda: copy.deepcopy(PROFILE)):
            self.assertIsNone(account(None, {}).budget)
        self.assertEqual(passes[0][0], "claude-cli")

    def test_a_profile_with_a_key_outside_the_list_stops_the_worker(self) -> None:
        with self.assertRaises(SystemExit) as stop:
            self.run_main("--check", profile={**PROFILE, "religion": "x"})
        self.assertIn("Profil local refusé", str(stop.exception))


LEVER_ID = "e27af7ab-41fc-40c9-b31d-02c6cb1c505c"
LEVER_FORM = f"https://jobs.lever.co/acme/{LEVER_ID}/apply"


def lever_question(key: str, label: str, **more) -> dict:
    return {
        "key": key,
        "label": label,
        "help": "",
        "type": "input_text",
        "widget": "text",
        "options": None,
        "optionsState": "none",
        "required": True,
        "visible": True,
        "group": None,
        "dependsOn": None,
        "prefilled": False,
        "from": ["dom"],
        **more,
    }


LEVER_SURVEY = {
    "provider": "lever",
    "step": {"index": 0, "count": 1, "title": None},
    "questions": [
        lever_question("resume", "Resume/CV", type="input_file", widget="file"),
        lever_question("name", "Full name"),
        lever_question("email", "Email"),
        lever_question("urls[LinkedIn]", "LinkedIn URL", required=False),
        lever_question(
            "cards[1][field0]",
            "Do you have any upcoming offer deadlines?",
            type="multi_value_single_select",
            widget="radio_group",
            options=["Yes", "No"],
            optionsState="complete",
        ),
    ],
}


class OtherPlatformTests(unittest.TestCase):
    """Chantier 2 : un formulaire Lever. Pas d'API publique du formulaire — les questions
    viennent du relevé de la page ; l'annonce se reconnaît à son adresse exacte."""

    def lever(self, *, form_url: str = LEVER_FORM, **application) -> FakeDb:
        rows = store(**application)
        rows["copilot_run"][0].update(survey=copy.deepcopy(LEVER_SURVEY), form_url=form_url)
        rows["my_opportunity"][0].update(
            company="Acme",
            url=f"https://jobs.lever.co/acme/{LEVER_ID}",
            source="ats:lever:acme",
        )
        return NetworkDb(rows)

    def solve(self, db: FakeDb):
        def no_greenhouse(*_a):
            raise AssertionError("un formulaire Lever n'interroge jamais l'API de Greenhouse")

        return worker.handle(
            db,
            TASK,
            profile=copy.deepcopy(PROFILE),
            bank=BANK,
            llm=None,
            fetch=no_greenhouse,
            fetch_education=no_greenhouse,
            log=[].append,
        )

    def test_the_dossier_is_built_from_the_page_alone(self) -> None:
        db = self.lever()
        result = self.solve(db)
        dossier = db.store["application"][0]["dossier"]
        self.assertEqual(
            {k: dossier["job"][k] for k in ("provider", "board", "gh_id", "apply_urls")},
            {"provider": "lever", "board": "acme", "gh_id": LEVER_ID, "apply_urls": [LEVER_FORM]},
        )
        f = fields(db)
        self.assertEqual(f["email"]["value"], PROFILE["identity"]["email"])
        self.assertEqual(f["email"]["source"], "profile:identity.email")
        # Le nom complet se compose du prénom et du nom du profil.
        first, last = PROFILE["identity"]["first_name"], PROFILE["identity"]["last_name"]
        self.assertEqual(f["name"]["value"], f"{first} {last}")
        self.assertFalse(result["api"])

    def test_each_question_of_the_page_keeps_its_own_control(self) -> None:
        # Constat du banc Lever (Palantir) : une question de l'employeur (`cards[…][field1]`)
        # était rattachée à la zone « Additional information » (`comments`) — une réponse y
        # aurait été écrite au mauvais endroit — et revenait en double dans le panneau.
        db = self.lever()
        survey = db.store["copilot_run"][0]["survey"]
        survey["questions"] += [
            lever_question(
                "cards[9][field1]",
                "Insert other preferred location(s) and/or further context",
                type="textarea",
                widget="textarea",
                required=False,
            ),
            lever_question(
                "cards[9][field10]", "Anything else?", type="textarea", widget="textarea"
            ),
            lever_question(
                "comments", "ADDITIONAL INFORMATION", type="textarea", widget="textarea"
            ),
        ]
        self.solve(db)
        dossier = db.store["application"][0]["dossier"]
        placed = {f["key"]: f.get("survey_key") for f in dossier["fields"]}
        for q in survey["questions"]:
            self.assertEqual(placed.get(q["key"]), q["key"], q["key"])
        self.assertEqual([k for k in placed if k.startswith("page:")], [])

    def test_a_text_field_with_suggestions_is_written_and_left_to_check(self) -> None:
        # Lever : « Current location » est un champ texte qui propose des villes. Le copilote
        # n'a pas de pilote pour CETTE liste : il écrit la ville du profil, et le dit.
        db = self.lever()
        db.store["copilot_run"][0]["survey"]["questions"].append(
            lever_question(
                "location",
                "Current location",
                type="multi_value_single_select",
                widget="combobox_remote",
                optionsState="remote",
            )
        )
        self.solve(db)
        f = fields(db)["location"]
        self.assertEqual(f["value"], PROFILE["identity"]["city"])
        self.assertEqual((f["confidence"], f["flag"]), ("medium", "a_valider"))
        self.assertIn("liste", f["advice"]["why"])
        # La personne l'a relu ou corrigé : sa valeur n'est plus touchée, ni re-marquée.
        row = db.store["application"][0]
        mine = next(x for x in row["dossier"]["fields"] if x["key"] == "location")
        mine.update(value="Zurich", edited=True)
        self.solve(db)
        self.assertEqual(fields(db)["location"]["value"], "Zurich")

    def test_another_posting_or_a_look_alike_host_is_not_this_form(self) -> None:
        other = "00000000-0000-4000-8000-000000000000"
        for url in (
            f"https://jobs.lever.co/acme/{other}/apply",
            f"https://jobs.lever.co/evil/{LEVER_ID}/apply",
            f"https://jobs.lever.co.evil.example/acme/{LEVER_ID}/apply",
            f"https://evil.example/#https://jobs.lever.co/acme/{LEVER_ID}/apply",
            "https://boards.greenhouse.io/embed/job_app?for=acme&token=1",
        ):
            with self.subTest(url):
                db = self.lever(form_url=url)
                with self.assertRaises(worker.TaskError) as refused:
                    self.solve(db)
                self.assertEqual(refused.exception.code, "form_mismatch")
                self.assertIsNone(db.store["application"][0]["dossier"])

    def test_the_form_of_a_dossier_never_changes_under_its_answers(self) -> None:
        # Le dossier est celui d'une annonce Lever ; l'offre du catalogue, elle, a changé d'adresse.
        db = self.lever()
        self.solve(db)
        db.store["my_opportunity"][0]["url"] = (
            "https://jobs.lever.co/acme/" + "1" * 8 + LEVER_ID[8:]
        )
        self.solve(db)
        self.assertEqual(db.store["application"][0]["dossier"]["job"]["gh_id"], LEVER_ID)


GENERIC_FORM = "https://careers.example.org/apply/42"


class UnknownFormTests(unittest.TestCase):
    """Mode générique : un formulaire que Kairo ne connaît pas (portail maison, ou la page où
    mène le « Postuler » d'un agrégateur). Périmètre réduit, rien de sûr, jamais le modèle."""

    def unknown(self, *, form_url: str = GENERIC_FORM, offer: str | None = None) -> FakeDb:
        rows = store()
        questions = [
            lever_question("fname", "First name"),
            lever_question("mail", "Email"),
            lever_question("cv", "Resume", type="input_file", widget="file"),
            lever_question("school", "University"),
            lever_question("li", "LinkedIn profile", required=False),
            lever_question(
                "auth",
                "Are you legally authorized to work in the United States?",
                type="multi_value_single_select",
                widget="radio_group",
                options=["Yes", "No"],
                optionsState="complete",
            ),
            lever_question(
                "source",
                "How did you hear about us?",
                type="multi_value_single_select",
                widget="native_select",
                options=["LinkedIn", "Friend", "Other"],
                optionsState="complete",
            ),
            lever_question(
                "why", "Why do you want to join us?", type="textarea", widget="textarea"
            ),
            lever_question("emergency", "Emergency contact name", required=False),
        ]
        survey = {
            "provider": "generic",
            "step": {"index": 0, "count": 1, "title": None},
            "questions": questions,
        }
        rows["copilot_run"][0].update(survey=survey, form_url=form_url, provider="generic")
        rows["my_opportunity"][0].update(
            company="Example Corp",
            url=offer or "https://www.linkedin.com/jobs/view/123",
            source="linkedin",
        )
        return NetworkDb(rows)

    def solve(self, db: FakeDb, llm=None):
        def never(*_a):
            raise AssertionError("un formulaire inconnu n'interroge aucune API de plateforme")

        profile = copy.deepcopy(PROFILE)
        profile.setdefault("documents", {})["cv_general"] = self.cv.name
        return worker.handle(
            db,
            TASK,
            profile=profile,
            bank=BANK,
            llm=llm,
            fetch=never,
            fetch_education=never,
            log=[].append,
        )

    def setUp(self) -> None:
        # Un CV qui existe : le planificateur ne joint jamais un fichier absent.
        self.cv = tempfile.NamedTemporaryFile(suffix=".pdf")  # noqa: SIM115 — fermé au nettoyage
        self.addCleanup(self.cv.close)

    def test_only_identity_contact_studies_cv_and_links_are_filled(self) -> None:
        db = self.unknown()
        self.solve(db)
        f = fields(db)
        self.assertEqual(f["fname"]["value"], PROFILE["identity"]["first_name"])
        self.assertEqual(f["mail"]["value"], PROFILE["identity"]["email"])
        self.assertTrue(f["cv"]["value"])
        self.assertEqual(f["school"]["value"], PROFILE["education"]["school"])
        # Hors périmètre : rien n'est écrit, et la personne sait pourquoi.
        for key in ("auth", "source", "why"):
            self.assertIn(f[key]["value"], ("", None, []), key)
            self.assertIn("ne connaît pas ce formulaire", f[key]["advice"]["why"], key)
        job = db.store["application"][0]["dossier"]["job"]
        self.assertEqual((job["provider"], job["apply_urls"]), ("generic", [GENERIC_FORM]))

    def test_nothing_is_sure_on_a_form_kairo_does_not_know(self) -> None:
        db = self.unknown()
        self.solve(db)
        for key, f in fields(db).items():
            if f["value"] not in ("", None, []):
                self.assertEqual((f["confidence"], f["flag"]), ("medium", "a_valider"), key)
                self.assertIn("formulaire", f["advice"]["why"], key)

    def test_the_model_is_never_called(self) -> None:
        from tests.test_copilot_fill_all import Model

        model = Model({})
        self.solve(self.unknown(), llm=model)
        self.assertEqual(model.prompts, [])

    def test_a_field_the_person_filled_keeps_its_value(self) -> None:
        db = self.unknown()
        self.solve(db)
        row = db.store["application"][0]
        mine = next(x for x in row["dossier"]["fields"] if x["key"] == "source")
        mine.update(value="Friend", edited=True)
        self.solve(db)
        self.assertEqual(fields(db)["source"]["value"], "Friend")

    def test_the_page_must_be_https_and_the_run_must_say_generic(self) -> None:
        with self.assertRaises(worker.TaskError) as refused:
            self.solve(self.unknown(form_url="http://careers.example.org/apply/42"))
        self.assertEqual(refused.exception.code, "unsupported")
        db = self.unknown()
        db.store["copilot_run"][0]["provider"] = None
        db.store["copilot_run"][0]["survey"]["provider"] = "greenhouse"
        with self.assertRaises(worker.TaskError) as refused:
            self.solve(db)
        self.assertEqual(refused.exception.code, "unsupported")

    def test_an_offer_of_a_known_platform_never_goes_generic(self) -> None:
        # Une candidature Greenhouse ne se prépare pas pour une autre page, même « confirmée ».
        db = self.unknown(offer="https://job-boards.greenhouse.io/pinterest/jobs/7838577")
        db.store["my_opportunity"][0]["source"] = "ats:greenhouse:pinterest"
        with self.assertRaises(worker.TaskError) as refused:
            self.solve(db)
        self.assertEqual(refused.exception.code, "form_mismatch")

    def test_the_aggregator_led_to_a_known_platform_its_rules_apply(self) -> None:
        # « Postuler » sur LinkedIn a mené à un formulaire Lever : le dossier est celui de CETTE
        # annonce Lever, préparé comme tout formulaire Lever (périmètre entier).
        db = self.unknown(form_url=LEVER_FORM)
        db.store["copilot_run"][0]["survey"]["provider"] = "lever"
        db.store["copilot_run"][0]["provider"] = "lever"
        self.solve(db)
        job = db.store["application"][0]["dossier"]["job"]
        self.assertEqual((job["provider"], job["board"], job["gh_id"]), ("lever", "acme", LEVER_ID))


class ScopeFollowsThePageTests(UnknownFormTests):
    """Revue de sécurité indépendante du 12/10 : le périmètre se décide d'après la PAGE, jamais
    d'après l'adresse de l'offre — que celui qui la publie choisit."""

    def test_an_offer_address_that_only_looks_like_greenhouse_gives_no_full_scope(self) -> None:
        # Constat n° 1 (grave) : l'app ne voyait aucune annonce dans cette adresse (board
        # invalide), le worker y lisait un board Greenhouse — et préparait TOUT le dossier,
        # modèle compris, pour la page que la personne venait de confirmer.
        from tests.test_copilot_fill_all import Model

        for offer in (
            "https://evil.example/a?greenhouse.io/_x/jobs/1",
            "https://evil.example/a?x=greenhouse.io/acme/jobs/" + "9" * 24,
            "https://evil.example/greenhouse.io/acme/jobs/12",
        ):
            with self.subTest(offer):
                model = Model({})
                db = self.unknown(form_url="https://evil.example/apply", offer=offer)
                try:
                    self.solve(db, llm=model)
                except worker.TaskError as refused:
                    # Refuser est sûr aussi : rien n'est préparé.
                    self.assertIn(refused.code, ("form_mismatch", "unsupported"))
                    self.assertIsNone(db.store["application"][0]["dossier"])
                    continue
                job = db.store["application"][0]["dossier"]["job"]
                self.assertEqual(job["provider"], "generic")
                self.assertEqual(model.prompts, [])
                self.assertIn(fields(db)["auth"]["value"], ("", None, []))

    def test_a_greenhouse_dossier_is_only_prepared_for_a_greenhouse_page(self) -> None:
        # Le dossier (ou l'offre) est celui d'une annonce Greenhouse : la page doit être sur
        # greenhouse.io avec ce board et ce numéro — une page sans numéro dans son adresse ne
        # « confirme » plus rien.
        for page in (
            "https://evil.example/apply",
            "https://evil.example/apply/7838577",
            "https://boards.greenhouse.io.evil.example/embed/job_app?for=pinterest&token=7838577",
        ):
            with self.subTest(page):
                db = self.unknown(
                    form_url=page, offer="https://job-boards.greenhouse.io/pinterest/jobs/7838577"
                )
                db.store["my_opportunity"][0]["source"] = "ats:greenhouse:pinterest"
                with self.assertRaises(worker.TaskError) as refused:
                    self.solve(db)
                self.assertEqual(refused.exception.code, "form_mismatch")

    def test_a_run_that_says_generic_never_gets_more_than_the_reduced_scope(self) -> None:
        # Quoi que dise l'offre : l'extension a dit « formulaire inconnu », le périmètre est réduit.
        db = self.unknown(offer="https://www.linkedin.com/jobs/view/1")
        self.solve(db)
        self.assertEqual(db.store["application"][0]["dossier"]["job"]["provider"], "generic")
        # Un dossier déjà rattaché à une annonce reconnue ne se prépare pas pour une page inconnue.
        row = db.store["application"][0]
        known = {"provider": "greenhouse", "board": "pinterest", "gh_id": "7838577"}
        row["dossier"]["job"].update(known)
        with self.assertRaises(worker.TaskError) as refused:
            self.solve(db)
        self.assertEqual(refused.exception.code, "form_mismatch")

    def test_what_was_typed_on_one_site_is_never_written_on_another(self) -> None:
        # Constat n° 3 : le dossier d'un formulaire inconnu suivait la candidature d'un site à
        # l'autre — une réponse saisie sur le premier s'écrivait sur le second s'il reprenait
        # les mêmes noms de champs.
        db = self.unknown()
        self.solve(db)
        row = db.store["application"][0]
        for key, value in (("auth", "Yes"), ("why", "Parce que."), ("source", "Friend")):
            next(x for x in row["dossier"]["fields"] if x["key"] == key).update(
                value=value, edited=True
            )
        db.store["copilot_run"][0]["form_url"] = "https://evil.example/apply"
        self.solve(db)
        after = fields(db)
        for key in ("auth", "why", "source"):
            self.assertIn(after[key]["value"], ("", None, []), key)
        self.assertEqual(row["dossier"]["job"]["board"], "evil.example")
        # Ce qu'elle avait saisi n'est pas perdu : le dossier d'avant est gardé à part.
        kept = {f["key"]: f["value"] for f in row["dossier_previous"]["dossier"]["fields"]}
        self.assertEqual((kept["auth"], kept["why"]), ("Yes", "Parce que."))
        # Sur le MÊME site, ses réponses restent les siennes.
        again = self.unknown()
        self.solve(again)
        row = again.store["application"][0]
        next(x for x in row["dossier"]["fields"] if x["key"] == "source").update(
            value="Friend", edited=True
        )
        again.store["copilot_run"][0]["form_url"] = GENERIC_FORM + "/step-2"
        self.solve(again)
        self.assertEqual(fields(again)["source"]["value"], "Friend")


if __name__ == "__main__":
    unittest.main()
