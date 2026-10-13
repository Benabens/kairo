"""Le mois de fin d'études du profil est lu PARTOUT où un formulaire le demande (test réel du
13/10, point 27 : « June / July 2028 » écrit partout, pour un diplôme en janvier 2028).

Le bloc « Education » de Greenhouse, les listes de dates et les champs « date de diplôme » le
lisaient déjà (lot copilot-q). Restaient, relevés à l'audit :
- une liste de MOIS hors de ce bloc (« Expected graduation month ») : la question partait au
  modèle avec l'année seule — qui n'a aucun moyen de connaître le mois ;
- « d'ici juin 2028, auras-tu ton diplôme ? » : l'année seule, donc jamais de réponse la même
  année, même quand le mois tranche ;
- un champ « MM/YYYY » : le mois en toutes lettres ;
- le mois de DÉBUT des études, jamais écrit avec l'année.
Un mois n'est jamais supposé : sans lui, la question est à la personne. Profil fictif.
"""

from __future__ import annotations

import unittest

from tests.copilot_forms import one, question
from tests.test_copilot_fill_all import Model, profile

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]
# Le modèle du 13/10 : « le plus courant ».
JUNE = Model({"": ("June", "La plupart des diplômes finissent en juin.", [])})


def left_to_her(test: unittest.TestCase, f: dict) -> None:
    test.assertIn(f["value"], ("", None, []), f["label"])
    test.assertEqual(f["kind"], "unknown", f["label"])
    test.assertTrue((f.get("advice") or {}).get("why"), f["label"])


class AListOfMonthsTests(unittest.TestCase):
    def test_her_graduation_month_answers_a_list_of_months(self) -> None:
        for label in (
            "Expected graduation month",
            "Graduation Month",
            "Mois d'obtention du diplôme",
        ):
            with self.subTest(label=label):
                f = one(profile(graduation_month=1), question("m", label, MONTHS))
                self.assertEqual(
                    (f["value"], f["source"], f["confidence"], f["flag"]),
                    ("January", "profile:education.graduation_month", "high", None),
                )

    def test_months_written_as_numbers_or_in_french(self) -> None:
        numbers = [f"{n:02d}" for n in range(1, 13)]
        f = one(profile(graduation_month=1), question("m", "Graduation month", numbers))
        self.assertEqual(f["value"], "01")
        french = ["Mois", "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août"]
        french += ["septembre", "octobre", "novembre", "décembre"]
        f = one(profile(graduation_month="January"), question("m", "Graduation month", french))
        self.assertEqual(f["value"], "janvier")

    def test_without_the_month_it_is_asked_never_read_from_the_year(self) -> None:
        # Constat de l'audit : « Fin des études (année) : 2028 » partait au modèle, pour une
        # liste de mois.
        model = Model({"": ("June", "x", [])})
        f = one(profile(), question("m", "Expected graduation month", MONTHS), llm=model)
        left_to_her(self, f)
        self.assertIn("mois", f["advice"]["why"])
        self.assertEqual(model.prompts, [])
        self.assertEqual(f["options"], MONTHS)

    def test_the_month_her_studies_began(self) -> None:
        q = question("m", "Degree start month", MONTHS)
        f = one(profile(start_month=9), q)
        self.assertEqual((f["value"], f["source"]), ("September", "profile:education.start_month"))
        left_to_her(self, one(profile(graduation_month=1), q))

    def test_the_month_she_can_start_full_time_is_not_her_graduation_month(self) -> None:
        # Jane Street : « Approximately when do you expect to begin full time employment? »
        # (mois, puis année). Le mois où elle peut commencer n'est pas un fait de son profil.
        q = question("m", "Approximately when do you expect to begin full time employment?", MONTHS)
        f = one(profile(graduation_month=1), q, llm=JUNE)
        left_to_her(self, f)
        self.assertEqual(JUNE.prompts, [])

    def test_a_list_of_months_about_something_else_is_left_alone(self) -> None:
        f = one(profile(graduation_month=1), question("m", "Month of your last eye exam", MONTHS))
        self.assertIn(f["value"], ("", None))
        self.assertNotEqual(f.get("source"), "profile:education.graduation_month")


class ByADateTests(unittest.TestCase):
    YES_NO = ["Yes", "No"]

    def ask(self, label: str, **education) -> dict:
        return one(profile(**education), question("q", label, self.YES_NO))

    def test_the_same_year_is_settled_by_the_month(self) -> None:
        label = "By June 2028, will you have completed your Bachelor's degree?"
        self.assertEqual(self.ask(label, graduation_month=1)["value"], "Yes")
        self.assertEqual(self.ask(label, graduation_month=6)["value"], "Yes")
        self.assertEqual(self.ask(label, graduation_month=7)["value"], "No")

    def test_without_her_month_the_same_year_is_asked(self) -> None:
        f = self.ask("By June 2028, will you have completed your Bachelor's degree?")
        self.assertIn(f["value"], ("", None))

    def test_a_question_that_gives_no_month_is_not_settled_by_hers(self) -> None:
        # « By 2028 » : le début ou la fin de l'année ? Pas tranché par un mois supposé.
        f = self.ask("By 2028, will you have completed your Bachelor's degree?", graduation_month=7)
        self.assertIn(f["value"], ("", None))

    def test_another_year_never_needed_the_month(self) -> None:
        label = "By June 2029, will you have completed your Bachelor's degree?"
        self.assertEqual(self.ask(label)["value"], "Yes")
        label = "By June 2027, will you have completed your Bachelor's degree?"
        self.assertEqual(self.ask(label, graduation_month=1)["value"], "No")


class ADateInAFreeFieldTests(unittest.TestCase):
    def test_the_format_the_label_asks_for(self) -> None:
        p = profile(graduation_month=1)
        self.assertEqual(one(p, question("d", "Expected graduation date"))["value"], "January 2028")
        self.assertEqual(
            one(p, question("d", "Expected graduation date (MM/YYYY)"))["value"], "01/2028"
        )
        self.assertEqual(one(p, question("d", "Graduation date (YYYY-MM)"))["value"], "2028-01")
        # Un jour demandé : il n'est pas dans le profil, et jamais supposé.
        f = one(p, question("d", "Expected graduation date (DD/MM/YYYY)"))
        left_to_her(self, f)
        self.assertIn("jour", f["advice"]["why"])

    def test_the_year_alone_stays_the_year(self) -> None:
        p = profile(graduation_month=1)
        self.assertEqual(one(p, question("d", "Graduation year"))["value"], "2028")
        self.assertEqual(one(profile(), question("d", "Expected graduation date"))["value"], "2028")

    def test_the_date_her_studies_began(self) -> None:
        p = profile(start_month=9)
        self.assertEqual(one(p, question("d", "Degree start date"))["value"], "September 2024")
        self.assertEqual(one(p, question("d", "Degree start date (MM/YYYY)"))["value"], "09/2024")
        self.assertEqual(one(profile(), question("d", "Degree start date"))["value"], "2024")


if __name__ == "__main__":
    unittest.main()
