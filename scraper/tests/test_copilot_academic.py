"""Programmes de recherche (chantier du 26/10) : le DOSSIER ACADÉMIQUE — lettres de
recommandation, statement of purpose, déclaration de recherche — est une tâche de la personne.
Le copilote ne le rédige pas, n'y met ni un fait du profil, ni la mémoire du compte, ni un
modèle : la question lui revient avec sa raison. Profil fictif."""

from __future__ import annotations

import unittest

from apply import expects
from tests.copilot_forms import one, question
from tests.test_copilot_fill_all import profile


class AcademicTests(unittest.TestCase):
    def test_a_statement_of_purpose_is_never_written(self) -> None:
        f = one(
            profile(),
            question("sop", "Statement of purpose (max. 500 words)", type="textarea"),
        )
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertIn("tu prépares toi-même", f["advice"]["why"])

    def test_a_recommendation_letter_upload_is_left_to_her(self) -> None:
        f = one(
            profile(),
            question("rec", "Letter of recommendation", type="input_file", widget="file"),
        )
        self.assertEqual(f["value"], "")
        self.assertIn("lettre de recommandation", f["advice"]["why"])

    def test_the_section_title_counts_the_explanation_alone_does_not(self) -> None:
        self.assertEqual(
            expects.wanted("Upload", section="Research statement").kind, expects.ACADEMIC
        )
        weak = expects.wanted(
            "First name", section="Personal details — Two letters of recommendation will follow"
        )
        self.assertFalse(weak.strong)
        # Une explication de section qui parle de lettres ne vide pas le prénom.
        section = "Personal details — Two letters of recommendation will follow"
        first = one(profile(), question("first_name", "First name", group=section))
        self.assertNotEqual(first["value"], "")

    def test_any_value_in_such_a_field_is_refused(self) -> None:
        asked = expects.wanted("Personal statement")
        self.assertIsNotNone(expects.refused("textarea", asked, "Dear committee, …"))
        self.assertIsNotNone(expects.refused("input_text", asked, "https://example.org/sop.pdf"))

    def test_a_question_that_only_mentions_a_letter_is_ordinary(self) -> None:
        self.assertIsNone(expects.wanted("Who referred you to this program?"))
        self.assertIsNone(expects.wanted("Cover letter"))  # pièce du candidat : déjà gérée
