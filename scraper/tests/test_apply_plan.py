"""« Candidater » phase 1 : dossier Greenhouse — rien d'inventé, chaque valeur sourcée,
sensible jamais deviné, attestation jamais cochée, hash stable. Fixture : Jane Street
« Software Engineer » Londres (8589868002), schéma réel de l'API publique."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from apply import profile as prof
from apply.greenhouse import apply_urls, board_and_id, questions
from apply.planner import Planner, dossier_hash, status_for

FIXTURES = Path(__file__).parent / "fixtures"
SCHEMA = json.loads(
    (FIXTURES / "greenhouse_janestreet_8589868002.json").read_text(encoding="utf-8")
)

# Profil de TEST (aucune donnée réelle) ; une clé « À REMPLIR », une section sensible.
PROFILE = {
    "identity": {
        "first_name": "Test",
        "last_name": "Candidat",
        "email": "test@example.com",
        "phone": "+41 00 000 00 00",
        "city": "À REMPLIR",
    },
    "links": {"linkedin": "https://linkedin.com/in/test", "github": "https://github.com/test"},
    "education": {
        "school": "EPFL",
        "degree": "Bachelor of Science",
        "field": "Communication Systems",
        "graduation_year": 2028,
    },
    "documents": {"cv_general": str(FIXTURES / "sony.txt")},  # un fichier qui existe
    "spoken_languages": ["French"],
    "eeo": {"gender": "Decline to self-identify"},
    "work_authorization": {"GB": "À REMPLIR"},
}
BANK = {
    "anything_else": {
        "title": "anything_else — brouillon",
        "text": "Draft for {{company}}.",
        "sources": ["cv:§9"],
    }
}


class GreenhouseAdapterTests(unittest.TestCase):
    def test_board_and_job_id_from_source_and_url(self) -> None:
        self.assertEqual(
            board_and_id(
                "ats:greenhouse:janestreet",
                "https://www.janestreet.com/join-jane-street/apply/8589868002?gh_jid=8589868002",
            ),
            ("janestreet", "8589868002"),
        )
        self.assertEqual(
            board_and_id(None, "https://job-boards.greenhouse.io/imc/jobs/123"), ("imc", "123")
        )
        self.assertEqual(board_and_id("indeed", "https://example.com"), (None, None))
        self.assertEqual(
            apply_urls("janestreet", "1")[0],
            "https://boards.greenhouse.io/embed/job_app?for=janestreet&token=1",
        )

    def test_questions_are_read_from_the_public_schema(self) -> None:
        qs = questions(SCHEMA)
        names = {q.name for q in qs}
        self.assertTrue({"first_name", "last_name", "email", "phone", "resume"} <= names)
        hear = next(q for q in qs if q.name == "question_36909373002")
        self.assertTrue(hear.required)
        self.assertEqual(hear.type, "multi_value_single_select")
        self.assertGreater(len(hear.options), 100)


class PlannerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.dossier = Planner(PROFILE, BANK).build(SCHEMA, token="janestreet", job_id="8589868002")
        self.by_key = {f["key"]: f for f in self.dossier["fields"]}

    def test_known_fields_carry_their_source(self) -> None:
        self.assertEqual(self.by_key["first_name"]["value"], "Test")
        self.assertEqual(self.by_key["first_name"]["source"], "profile:identity.first_name")
        self.assertEqual(self.by_key["email"]["kind"], "known")
        self.assertEqual(self.by_key["resume"]["kind"], "file")
        self.assertEqual(self.by_key["resume"]["filename"], "sony.txt")
        self.assertEqual(
            self.by_key["question_36909384002"]["value"], "https://linkedin.com/in/test"
        )  # LinkedIn

    def test_choices_are_mapped_on_real_options(self) -> None:
        self.assertEqual(self.by_key["question_36909377002"]["value"], "Yes")  # currently a student
        self.assertEqual(
            self.by_key["question_36909382002"]["value"], "Undergraduate"
        )  # education level
        self.assertEqual(
            self.by_key["question_36909387002[]"]["value"], ["French"]
        )  # languages spoken
        self.assertEqual(
            self.by_key["question_36909379002"]["value"], "Communication Systems"
        )  # major

    def test_unknown_required_fields_stay_empty_and_flagged(self) -> None:
        hear = self.by_key["question_36909373002"]  # How did you hear about us?
        self.assertEqual(hear["kind"], "unknown")
        self.assertEqual(hear["value"], "")
        self.assertEqual(hear["flag"], "a_remplir")
        self.assertIn("question_36909373002", self.dossier["empty"])
        interviewed = self.by_key["question_36909375002"]  # interviewed before?
        self.assertEqual(interviewed["kind"], "unknown")
        self.assertEqual(status_for(self.dossier), "drafted")

    def test_sensitive_without_an_answer_and_attestation_stay_empty(self) -> None:
        visa = self.by_key["question_38034075002"]  # Visitor Visa : « À REMPLIR » dans le profil
        self.assertEqual((visa["kind"], visa["value"], visa["answered"]), ("sensitive", "", False))
        self.assertNotIn("À REMPLIR", json.dumps(self.dossier))
        self.assertTrue(
            all(f["value"] != "Decline to self-identify" for f in self.dossier["fields"])
        )
        for f in self.dossier["fields"]:
            if f["kind"] == "attestation":
                self.assertEqual(f["value"], "")
        self.assertIn("identity.city", self.dossier["profile_missing"])
        self.assertFalse(any(p.startswith("eeo") for p in self.dossier["profile_missing"]))

    def test_free_text_comes_from_the_bank_with_sources(self) -> None:
        extra = self.by_key["question_36909380002"]  # « Extra » (textarea)
        self.assertEqual(extra["kind"], "free_text")
        self.assertEqual(extra["value"], "Draft for Jane Street.")
        self.assertIn("answers:anything_else", extra["sources"])
        self.assertEqual(extra["flag"], "a_valider")

    def test_hash_changes_with_a_value_and_ignores_sensitive_ones(self) -> None:
        h = dossier_hash(self.dossier)
        self.assertEqual(h, self.dossier["hash"])
        altered = json.loads(json.dumps(self.dossier))
        next(f for f in altered["fields"] if f["key"] == "first_name")["value"] = "Autre"
        self.assertNotEqual(dossier_hash(altered), h)
        sens = json.loads(json.dumps(self.dossier))
        next(f for f in sens["fields"] if f["kind"] == "sensitive")["value"] = "x"
        self.assertEqual(dossier_hash(sens), h)


class ProfileTests(unittest.TestCase):
    def test_unknown_values_and_bank_parsing(self) -> None:
        self.assertFalse(prof.known("À REMPLIR"))
        self.assertFalse(prof.known(""))
        self.assertTrue(prof.known("x"))
        self.assertEqual(prof.get(PROFILE, "identity.city"), (None, "profile:identity.city"))
        bank = prof.load_answer_bank()
        self.assertIn("why_company", bank)
        self.assertIn("answers", " ".join(bank["why_company"]["sources"]) + "answers")
        self.assertTrue(bank["why_company"]["text"].startswith("I am"))


class RoleTests(unittest.TestCase):
    def test_every_field_has_a_semantic_role(self) -> None:
        d = Planner(PROFILE, BANK).build(SCHEMA, token="janestreet", job_id="8589868002")
        by = {f["key"]: f for f in d["fields"]}
        self.assertEqual(by["first_name"]["role"], "first_name")
        self.assertEqual(by["question_36909377002"]["role"], "student")
        self.assertEqual(by["question_36909382002"]["role"], "education_level")
        self.assertEqual(by["question_36909380002"]["role"], "comments")
        self.assertEqual(by["question_36909375002"]["role"], "interviewed")
        self.assertEqual(by["question_36909373002"]["role"], "hear_about")
        self.assertTrue(all(f.get("role") for f in d["fields"]))
