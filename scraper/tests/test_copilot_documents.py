"""Copilote — le CV et le relevé de notes du compte (série du 13/10, point 16).

Neuf formulaires sur neuf sont partis sans CV ni relevé : le plan ne disait « document à
déposer » que si le fichier existait sur la machine du worker (jamais vrai pour un compte
public), et jamais pour un relevé. Désormais le worker lit les NOMS des documents que le compte
a déposés dans Kairo (`apply-documents/<compte>/`) ; l'extension va chercher le fichier.

Aucun réseau, aucun modèle ; rien n'est lu d'un document.
"""

from __future__ import annotations

import copy
import unittest
from unittest import mock

import copilot_worker as worker
from apply import cloud
from apply.planner import Planner, Question
from tests.fakes import FakeDb
from tests.test_apply_pinterest import BANK, PROFILE
from tests.test_copilot_worker import (
    LEVER_SURVEY,
    TASK,
    USER,
    OtherPlatformTests,
    _Queue,
    fields,
    lever_question,
)

OTHER = "user-other"
CV, TRANSCRIPT = "documents.cv_general", "documents.transcript"
JOB = {"title": "Software Engineering Intern", "company": "Acme", "location": "London, UK"}
TRANSCRIPT_LABEL = (
    "Please upload your academic record document (e.g. University Transcript, "
    "Transcript of Records, Marksheet, or Statement of Marks)."
)


class Bucket:
    def __init__(self, files: set[str], name: str, down: bool) -> None:
        self.files, self.name, self.down = files, name, down

    def list(self, folder: str, *_a, **_k) -> list[dict]:
        if self.down:
            raise ConnectionError("storage down")
        prefix = f"{self.name}/{folder}/"
        return [
            {"name": f.removeprefix(prefix)} for f in sorted(self.files) if f.startswith(prefix)
        ]


class StorageDb(FakeDb):
    """La base de test, avec le stockage des documents (noms seulement)."""

    def __init__(self, store: dict, files: set[str], *, down: bool = False) -> None:
        super().__init__(store)
        self.storage = mock.Mock(from_=lambda name: Bucket(files, name, down))


def stored(*names: str, user: str = USER) -> set[str]:
    return {f"apply-documents/{user}/{name}" for name in names}


def ask(label: str, *, documents: dict | None, required: bool = True, name: str = "q") -> dict:
    q = Question(label=label, name=name, type="input_file", required=required, options=[])
    return Planner(copy.deepcopy(PROFILE), {}, llm=None, documents=documents).field_for(q, JOB)


class StoredDocumentsTests(unittest.TestCase):
    def test_only_the_names_of_the_two_documents_of_this_account(self) -> None:
        files = stored("cv.pdf", "transcript.pdf", "autre.pdf") | stored("cv.pdf", user=OTHER)
        db = StorageDb({}, files)
        self.assertEqual(
            cloud.stored_documents(db, USER), {CV: "cv.pdf", TRANSCRIPT: "transcript.pdf"}
        )
        self.assertEqual(cloud.stored_documents(db, OTHER), {CV: "cv.pdf"})
        self.assertEqual(cloud.stored_documents(db, "user-sans-rien"), {})

    def test_a_storage_that_does_not_answer_means_no_document_never_a_crash(self) -> None:
        self.assertEqual(
            cloud.stored_documents(StorageDb({}, stored("cv.pdf"), down=True), USER), {}
        )
        # Un client sans stockage (tests, vieille configuration) : pareil.
        self.assertEqual(cloud.stored_documents(FakeDb({}), USER), {})


class PlannerTests(unittest.TestCase):
    def test_a_transcript_field_is_a_document_to_deposit_when_the_account_has_one(self) -> None:
        f = ask(TRANSCRIPT_LABEL, documents={CV: "cv.pdf", TRANSCRIPT: "transcript.pdf"})
        self.assertEqual(
            (f["kind"], f["value"], f["filename"]), ("file", "transcript.pdf", "transcript.pdf")
        )
        self.assertEqual(f["source"], "profile:documents.transcript")
        self.assertIsNone(f["flag"])
        for label in ("Relevé de notes", "Unofficial transcript", "Grade report (PDF)"):
            self.assertEqual(
                ask(label, documents={TRANSCRIPT: "transcript.pdf"})["kind"], "file", label
            )

    def test_without_a_transcript_the_field_says_where_to_deposit_it(self) -> None:
        f = ask(TRANSCRIPT_LABEL, documents={CV: "cv.pdf"})
        self.assertEqual((f["kind"], f["value"], f["flag"]), ("unknown", "", "a_remplir"))
        self.assertEqual(f["source"], "profile:documents.transcript")
        self.assertIn("Réglages", f["advice"]["why"])
        self.assertIn("relevé de notes", f["advice"]["why"])
        optional = ask(TRANSCRIPT_LABEL, documents={}, required=False)
        self.assertEqual(optional["flag"], "optionnel")

    def test_a_cv_field_follows_the_same_rule(self) -> None:
        self.assertEqual(ask("Resume/CV", documents={CV: "cv.pdf"}, name="resume")["kind"], "file")
        missing = ask("Resume/CV", documents={}, name="resume")
        self.assertEqual(
            (missing["kind"], missing["source"]), ("unknown", "profile:documents.cv_general")
        )

    def test_any_other_file_stays_to_the_person(self) -> None:
        both = {CV: "cv.pdf", TRANSCRIPT: "transcript.pdf"}
        for label in ("Portfolio", "School certificate", "Work sample", "Cover letter"):
            f = ask(label, documents=both)
            self.assertEqual((f["kind"], f["value"]), ("unknown", ""), label)

    def test_a_cv_is_never_put_in_a_transcript_field_nor_the_reverse(self) -> None:
        self.assertEqual(ask(TRANSCRIPT_LABEL, documents={CV: "cv.pdf"})["kind"], "unknown")
        self.assertEqual(
            ask("Resume/CV", documents={TRANSCRIPT: "transcript.pdf"}, name="resume")["kind"],
            "unknown",
        )


class WorkerTests(unittest.TestCase):
    """La tâche d'un compte lit SES documents dans le stockage, par le client de ce compte."""

    def survey(self) -> dict:
        survey = copy.deepcopy(LEVER_SURVEY)
        survey["questions"].append(
            lever_question("transcript", "Transcript", type="input_file", widget="file")
        )
        return survey

    def run_once(self, files: set[str], *, profile: dict | None = None) -> dict:
        rows = OtherPlatformTests.lever(self).store
        rows["copilot_run"][0]["survey"] = self.survey()
        account = StorageDb(rows, files)
        queue = _Queue(dict(TASK))
        local = copy.deepcopy(profile or PROFILE)
        with (
            mock.patch.object(worker.prof, "load_profile", lambda: local),
            mock.patch.object(
                worker, "fetch_schema", lambda *_a: self.fail("pas d'API pour Lever")
            ),
        ):
            done = worker.run_once(
                lambda user: queue if user is None else account,
                "claude-cli",
                "mac:claude-cli",
                account=worker.local_account(BANK, None),
                log=[].append,
            )
        self.assertEqual(done, 1)
        self.assertEqual(queue.updates[-1][3]["status"], "done", queue.updates[-1][3])
        return fields(account)

    def test_the_documents_of_the_account_are_what_the_plan_deposits(self) -> None:
        f = self.run_once(stored("cv.pdf", "transcript.pdf"))
        self.assertEqual((f["resume"]["kind"], f["resume"]["filename"]), ("file", "cv.pdf"))
        self.assertEqual(
            (f["transcript"]["kind"], f["transcript"]["filename"]), ("file", "transcript.pdf")
        )

    def test_the_documents_of_another_account_are_not_mine(self) -> None:
        f = self.run_once(stored("cv.pdf", "transcript.pdf", user=OTHER))
        self.assertEqual(f["transcript"]["kind"], "unknown")
        self.assertIn("Réglages", f["transcript"]["advice"]["why"])

    def test_a_local_profile_keeps_the_file_of_this_machine(self) -> None:
        # Le propriétaire, sur son Mac : un chemin de son fichier local qui existe vaut document
        # (il le choisit alors dans le panneau) — rien ne régresse pour lui.
        profile = copy.deepcopy(PROFILE)
        profile.setdefault("documents", {})["cv_general"] = __file__
        f = self.run_once(set(), profile=profile)
        self.assertEqual(f["resume"]["kind"], "file")
        # … et ce que le compte a déposé dans Kairo passe devant.
        g = self.run_once(stored("cv.pdf"), profile=profile)
        self.assertEqual(g["resume"]["filename"], "cv.pdf")


if __name__ == "__main__":
    unittest.main()
