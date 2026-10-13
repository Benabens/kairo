"""Les chiffres d'un texte rédigé (test réel du 13/10, point 23).

Constat : le brouillon collé chez Palantir citait « 37k lines », « 35 career boards »,
« Indeed/LinkedIn » — des chiffres que la personne avait retirés de son CV. Sa banque de
réponses n'avait pas suivi.

Ce que le code tient, pour tous les comptes :
- le modèle qui ADAPTE un brouillon n'y ajoute jamais un chiffre : chaque nombre du texte adapté
  est dans le brouillon ou dans l'offre, sinon l'adaptation est jetée (le brouillon reste) ;
- un brouillon dit quels chiffres il cite, hors ceux de son profil : « à vérifier » nomme ce
  qu'il y a à vérifier contre son CV.
Ce que le code ne sait pas faire (dit dans le rapport) : comparer ces chiffres au CV lui-même —
il n'en a que le PDF, que le worker du copilote n'ouvre pas.
"""

from __future__ import annotations

import unittest

from apply import figures
from tests.copilot_forms import one, question
from tests.test_copilot_fill_all import Model, profile

PROJECT = (
    "Kairo aggregates internships from 35 career boards, scores each one 0–100 and is about 37k "
    "lines with 160+ tests. In CS-233 I reached 5.75/6; the timetable is 258 MB, 3,600 lines of "
    "tests, for the summer of 2027."
)
BANK = {"project": {"title": "project", "text": PROJECT, "sources": []}}
ASKED = question(
    "p", "Tell us about a project you are proud of", type="textarea", widget="textarea"
)


class WhatAFigureIsTests(unittest.TestCase):
    def test_the_numbers_a_text_cites_as_written(self) -> None:
        self.assertEqual(
            figures.added(PROJECT),
            ["35", "0", "100", "37k", "160+", "5.75", "6", "258", "3,600", "2027"],
        )

    def test_a_code_or_a_name_is_not_a_figure(self) -> None:
        # Un nombre collé à des lettres est un nom (un cours, un processeur), pas un chiffre.
        self.assertEqual(figures.added("CS-233, x86 and MATH-111 in H2O"), [])
        self.assertEqual(figures.added("5-fold CV, 20% faster, <3% errors"), ["5", "20%", "3%"])

    def test_the_same_number_written_two_ways_is_the_same(self) -> None:
        self.assertEqual(
            figures.added("about 37,000 lines and 3600 tests", "37k lines, 3,600 tests"), []
        )
        self.assertEqual(figures.added("1.2M users, 5,5 sur 6", "1,200,000 users, 5.5/6"), [])
        self.assertEqual(figures.added("37 lines", "37k lines"), ["37"])

    def test_what_her_profile_already_says_is_not_listed(self) -> None:
        p = profile(gpa="5.75 / 6", graduation_month=7)
        left = figures.unbacked(PROJECT, p)
        # Sa moyenne et son échelle sont dans son profil ; une année n'est pas un chiffre à
        # défendre.
        for known in ("5.75", "6", "2027"):
            self.assertNotIn(known, left)
        self.assertEqual(left, ["35", "0", "100", "37k", "160+", "258", "3,600"])
        # Son téléphone ou son adresse ne « confirment » aucun chiffre.
        p["identity"]["phone"] = "+33 7 35 00 00 00"
        self.assertIn("35", figures.unbacked(PROJECT, p))


class TheModelAddsNoFigureTests(unittest.TestCase):
    def draft(self, adapted: str, **job) -> dict:
        return one(profile(), ASKED, bank=BANK, llm=Model(raw=adapted), job=job or None)

    def test_an_adaptation_that_invents_a_figure_is_thrown_away(self) -> None:
        f = self.draft(
            "Kairo aggregates internships from 50 career boards and has 37k lines of code."
        )
        self.assertEqual(f["value"], PROJECT)
        self.assertEqual((f["kind"], f["flag"]), ("free_text", "a_valider"))

    def test_an_adaptation_that_only_reuses_them_is_kept(self) -> None:
        adapted = "Kairo is about 37,000 lines with 160+ tests and scores each opening 0–100."
        self.assertEqual(self.draft(adapted)["value"], adapted)

    def test_a_number_of_the_offer_is_not_an_invention(self) -> None:
        adapted = "For your Summer 2028 internship: Kairo is about 37k lines with 160+ tests."
        f = self.draft(adapted, title="Software Engineering Intern, Summer 2028", company="Acme")
        self.assertEqual(f["value"], adapted)
        # Sans cette année dans l'offre, c'en serait une.
        self.assertEqual(self.draft(adapted)["value"], PROJECT)


class ADraftSaysWhatToCheckTests(unittest.TestCase):
    def test_the_reason_names_the_figures_it_cites(self) -> None:
        f = one(profile(), ASKED, bank=BANK)
        why = f["advice"]["why"]
        for figure in ("35", "37k", "160+", "3,600"):
            self.assertIn(figure, why)
        self.assertIn("CV", why)
        self.assertNotIn("2027", why)
        self.assertLessEqual(len(why), 400)

    def test_a_draft_without_figures_says_nothing_more(self) -> None:
        bank = {
            "project": {
                "title": "p",
                "text": "I built a journey planner with friends.",
                "sources": [],
            }
        }
        f = one(profile(), ASKED, bank=bank)
        self.assertEqual(f["value"], "I built a journey planner with friends.")
        self.assertNotIn("advice", f)

    def test_her_own_text_carries_no_such_reason(self) -> None:
        from tests.copilot_forms import resolve

        first = resolve(profile(), [ASKED], bank=BANK)
        first["p"].update(value="I wrote this myself, 12 times.", edited=True, source="ben")
        again = resolve(profile(), [ASKED], bank=BANK, previous={"fields": list(first.values())})
        self.assertEqual(again["p"]["value"], "I wrote this myself, 12 times.")
        self.assertNotIn("advice", again["p"])


if __name__ == "__main__":
    unittest.main()
