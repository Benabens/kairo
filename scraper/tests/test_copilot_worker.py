"""Copilote, jalon S1 — le worker : une tâche `resolve` de la file → le dossier en base.

Faux client Supabase en mémoire (tests/fakes.py) ; le formulaire est celui de Pinterest
7838577 (schéma de l'API + relevé réel du script de page). Aucun réseau, aucun modèle.
"""

from __future__ import annotations

import copy
import json
import unittest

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


if __name__ == "__main__":
    unittest.main()
