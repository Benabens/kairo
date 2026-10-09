"""Règles du planificateur corrigées ou écrites d'après le banc des 30 vrais formulaires
(docs/COPILOT-BENCH.md, 09/10). Les libellés sont ceux des formulaires ; le profil est fictif.
Une valeur fausse dans un champ « sûr » est plus grave qu'un champ vide : la personne ne la
relira pas."""

from __future__ import annotations

import copy
import unittest

from apply.greenhouse import Question
from apply.planner import Planner
from tests.test_apply_pinterest import PROFILE as BASE

JOB = {"location": "London, United Kingdom", "company": "Acme", "title": "Intern"}


def profile(**education) -> dict:
    p = copy.deepcopy(BASE)
    p["education"] |= education
    return p


def ask(
    label: str, kind: str = "input_text", options=(), *, required=False, p=None, job=JOB, name="q"
):
    q = Question(label=label, name=name, type=kind, required=required, options=list(options))
    return Planner(p or profile(), {}, llm=None).field_for(q, job)


SELECT, MULTI, FILE = "multi_value_single_select", "multi_value_multi_select", "input_file"


class FalseSureTests(unittest.TestCase):
    """Trois valeurs fausses écrites « sûres » sur le banc ; les précisions remplies d'office."""

    def test_a_discipline_of_a_degree_the_profile_does_not_prepare_is_not_answered(self) -> None:
        disciplines = ["Computer Science", "Communication Systems", "Mathematics"]
        f = ask("Please confirm your postgraduate discipline(s)", MULTI, disciplines)
        self.assertIn(f["value"], ("", [], None))
        self.assertEqual(f["kind"], "unknown")
        self.assertIn("ne prépares pas", f["advice"]["why"])
        rating = ask("What is your postgraduate academic performance rating?", SELECT, ["Top 5%"])
        self.assertIn(rating["value"], ("", None))
        # La discipline du diplôme qu'elle prépare, elle, reste répondue.
        mine = ask("Please confirm your undergraduate discipline(s)", MULTI, disciplines)
        self.assertIn(mine["value"], ("Communication Systems", ["Communication Systems"]))
        self.assertEqual(ask("Major", SELECT, disciplines)["value"], "Communication Systems")
        # Et un profil de master répond à la question « postgraduate ».
        master = profile(degree="MSc in Communication Systems")
        again = ask("Please confirm your postgraduate discipline(s)", MULTI, disciplines, p=master)
        self.assertIn(again["value"], ("Communication Systems", ["Communication Systems"]))

    def test_a_file_field_never_receives_a_text(self) -> None:
        label = (
            "Please upload your academic record document (e.g. University Transcript, "
            "Transcript of Records, Marksheet, or Statement of Marks)."
        )
        f = ask(label, FILE, required=True)
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        self.assertIn("relevé de notes", f["advice"]["why"])
        # Quel que soit le mot du libellé qui ressemble à un fait du profil.
        for other in (
            "School certificate",
            "Portfolio from your university",
            "LinkedIn export",
            "Upload your GitHub contributions",
        ):
            g = ask(other, FILE)
            self.assertEqual((g["kind"], g["value"]), ("unknown", ""), other)

    def test_a_conditional_follow_up_is_not_filled_by_default(self) -> None:
        for label in (
            "If latest field of study is not listed, please specify.",
            "We are always aiming to keep our school list inclusive of all institutions. If you do "
            'not see your University listed in the previous question, please choose "other" and '
            "let us know your school name here.",
            "If other, please specify your major",
            "If you selected other, which university do you attend?",
            "Si autre, précisez votre école",
        ):
            f = ask(label)
            self.assertEqual((f["kind"], f["value"]), ("unknown", ""), label)
            self.assertIn("d'avant", f["advice"]["why"], label)
        # Une question qui n'est pas une précision reste répondue.
        self.assertEqual(ask("Which university do you attend?")["value"], "EPFL")
        self.assertEqual(ask("Field of study")["value"], "Communication Systems")


if __name__ == "__main__":
    unittest.main()
