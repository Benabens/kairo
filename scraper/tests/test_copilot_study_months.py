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
from tests.test_copilot_asks import left_to_her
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


class TheRightQuestionTests(unittest.TestCase):
    """Relecture du 13/10 : « graduat » se lit aussi dans « Undergraduate » et « Graduate
    Scheme » — le mois de FIN partait, sûr, dans des questions qui demandent autre chose."""

    def test_the_month_her_studies_began_is_not_her_graduation_month(self) -> None:
        p = profile(graduation_month=1, start_month=9)
        for label in ("Undergraduate start month", "Diplôme : mois de début"):
            with self.subTest(label=label):
                f = one(p, question("m", label, MONTHS))
                self.assertEqual(
                    (f["value"], f["source"]), ("September", "profile:education.start_month")
                )
        # Sans mois de début dans son profil : jamais celui de la fin à la place.
        for label in ("Undergraduate start month", "Diplôme : mois de début"):
            with self.subTest(label=label, start="absent"):
                f = one(profile(graduation_month=1), question("m", label, MONTHS))
                self.assertIn(f["value"], ("", None))

    def test_the_month_a_job_starts_is_not_a_month_of_her_studies(self) -> None:
        p = profile(graduation_month=1, start_month=9)
        for label in (
            "Earliest start month for the Graduate Scheme",
            "Which month can you start your internship?",
            "Preferred start month",
        ):
            with self.subTest(label=label):
                # Sans modèle : aucune réponse d'ici, et jamais son mois de diplôme.
                f = one(p, question("m", label, MONTHS))
                self.assertIn(f["value"], ("", None))
                # Avec : ce que le modèle peut lire est sa disponibilité, pas ses études.
                f = one(p, question("m", label, MONTHS), llm=Model({"": ("June", "x", [])}))
                self.assertFalse(str(f.get("source")).startswith("profile:education."), f)
                for prompt in JUNE.prompts:
                    self.assertNotIn("études", prompt)

    def test_a_label_that_asks_month_and_year_gets_both(self) -> None:
        p = profile(graduation_month=1)
        f = one(p, question("d", "Graduation Date (Month, Year)"))
        self.assertEqual(f["value"], "January 2028")
        self.assertEqual(one(p, question("d", "Year of graduation"))["value"], "2028")


class AListOfDatesTests(unittest.TestCase):
    """Relecture du 13/10 : une liste de dates qui n'a PAS le mois du profil partait au modèle
    avec l'année seule — il rendait « June 2028 ». C'est le constat de la note, par un autre
    chemin."""

    DATES = ["December 2027", "June 2028", "December 2028"]

    def test_no_option_holds_her_month_so_it_is_asked_never_read_by_a_model(self) -> None:
        model = Model({"": ("June 2028", "La fin d'une année d'études.", [])})
        f = one(
            profile(graduation_month=1),
            question("d", "Expected graduation date", self.DATES),
            llm=model,
        )
        left_to_her(self, f)
        self.assertEqual(model.prompts, [])
        self.assertIn("janvier 2028", f["advice"]["why"])
        self.assertEqual(f["options"], self.DATES)

    def test_no_option_holds_her_year(self) -> None:
        model = Model({"": ("December 2027", "x", [])})
        f = one(
            profile(),
            question("d", "Expected graduation date", ["June 2026", "December 2027"]),
            llm=model,
        )
        left_to_her(self, f)
        self.assertEqual(model.prompts, [])

    def test_a_date_of_her_studies_is_never_read_by_a_model_anywhere(self) -> None:
        # Même quand le libellé n'a rien d'une question de diplôme reconnue par le code.
        model = Model({"": ("June 2028", "x", [])})
        for label in ("When will your degree be conferred?", "Degree start date"):
            with self.subTest(label=label):
                f = one(
                    profile(graduation_month=1, start_month=9),
                    question("d", label, self.DATES),
                    llm=model,
                )
                self.assertNotEqual(f.get("source"), "llm:choice")
        self.assertEqual(model.prompts, [])

    def test_a_list_of_years_about_the_start_of_her_studies_gets_her_start_year(self) -> None:
        # « underGRADUATe » n'est pas « graduation » : la question demande le DÉBUT (Jane Street).
        years = [str(y) for y in range(2020, 2030)]
        q = question("y", "What year did you begin your undergraduate degree?", years)
        f = one(profile(graduation_month=1), q)
        self.assertEqual((f["value"], f["source"]), ("2024", "profile:education.start_year"))

    def test_the_option_that_holds_her_month_is_still_hers(self) -> None:
        f = one(profile(graduation_month=6), question("d", "Expected graduation date", self.DATES))
        self.assertEqual(f["value"], "June 2028")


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
