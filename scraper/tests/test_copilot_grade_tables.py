"""Copilote — notes : mentions britanniques et pourcentages (série du 13/10, point 18).

Constat : des listes « First / 2:1 / 2:2 » ou des tranches en % restaient sans réponse alors que
le profil donne la moyenne (4.61 / 6). Une moyenne ne se convertit vers ces échelles QUE par la
table que la personne a écrite dans son profil (`education.gpa_tables`) : jamais à la
proportion, jamais devinée. Sans table : la question est à elle, et lui dit quoi ajouter.

Profil fictif ; rien n'est codé pour une école ni pour un pays d'origine.
"""

from __future__ import annotations

import copy
import unittest

from apply import fill, grades

SELECT = "multi_value_single_select"
UK = [
    "First Class Honours (1st)",
    "Upper Second Class (2:1)",
    "Lower Second Class (2:2)",
    "Third Class",
    "Other",
]
PERCENT = ["Below 50%", "50% - 59%", "60% - 69%", "70% - 79%", "80%+"]
UK_TABLE = {
    "name": "mon école",
    "to": "uk",
    "points": [[5.25, "first"], [4.75, "2:1"], [4.25, "2:2"], [4.0, "third"]],
}
PERCENT_TABLE = {"name": "mon école", "to": 100, "points": [[4, 50], [5, 70], [6, 100]]}


def field(label: str, options: list[str], **more) -> dict:
    return {
        "key": "q1", "survey_key": "q1", "label": label, "type": SELECT, "options": list(options),
        "kind": "unknown", "value": "", "required": True, "source": "(aucune source)",
        "confidence": "low", "flag": "a_remplir", **more,
    }  # fmt: skip


def answer(
    label: str, options: list[str], *, gpa: str | None = "4.61 / 6", tables=(), **more
) -> dict:
    f = field(label, options, **more)
    education = {"gpa_tables": copy.deepcopy(list(tables)), **({"gpa": gpa} if gpa else {})}
    fill.grades_block([f], {"education": education})
    return f


class ClassTableTests(unittest.TestCase):
    def test_a_class_table_is_read_or_ignored_never_repaired(self) -> None:
        (table,) = grades.class_tables([UK_TABLE])
        self.assertEqual((table.name, table.to), ("mon école", "uk"))
        self.assertEqual(table.grade_of(5.6), "first")
        self.assertEqual(table.grade_of(5.25), "first")
        self.assertEqual(table.grade_of(4.61), "2:2")
        self.assertEqual(table.grade_of(4.0), "third")
        # Sous le plus bas seuil déclaré : la table ne dit rien.
        self.assertIsNone(table.grade_of(3.9))
        for bad in (
            {"to": "uk", "points": [[5, "first"]]},  # un seul seuil : pas une table
            {"to": "uk", "points": [[5, "excellent"], [4, "2:1"]]},  # mention inconnue
            {"to": "uk", "points": [[5, "first"], [5, "2:1"]]},  # deux mentions au même seuil
            {"to": "uk", "points": [[4, "first"], [5, "2:1"]]},  # une meilleure mention plus bas
            {"to": "us", "points": [[5, "first"], [4, "2:1"]]},  # autre échelle
            {"to": "uk", "points": "5=first"},
            "uk",
        ):
            self.assertEqual(grades.class_tables([bad]), [], bad)
        # Une table numérique n'est pas une table de mentions, et l'inverse.
        self.assertEqual(grades.class_tables([PERCENT_TABLE]), [])
        self.assertEqual(grades.tables([UK_TABLE]), [])

    def test_a_british_class_under_the_words_of_a_form(self) -> None:
        for option, wanted in (
            ("First Class Honours (1st)", "first"),
            ("1st", "first"),
            ("First", "first"),
            ("Upper Second Class (2:1)", "2:1"),
            ("2.1", "2:1"),
            ("2:1 or above", "2:1"),
            ("Second Class Honours, Upper Division", "2:1"),
            ("Lower Second (2:2)", "2:2"),
            ("2:2", "2:2"),
            ("Third Class", "third"),
            ("3rd", "third"),
        ):
            self.assertEqual(grades.uk_class(option), wanted, option)
        for other in ("Other", "Pass", "N/A", "3.5 - 4.0", "First year student", "Distinction", ""):
            self.assertIsNone(grades.uk_class(other), other)
        self.assertTrue(grades.is_uk_list(UK))
        self.assertFalse(grades.is_uk_list(["First year", "Second year", "Third year"]))
        self.assertFalse(grades.is_uk_list(["Yes", "No"]))

    def test_percent_brackets_are_brackets(self) -> None:
        self.assertEqual(grades.percent_scale(PERCENT), 100)
        self.assertIsNone(grades.percent_scale(["3.0 - 3.5", "3.5 - 4.0"]))
        self.assertIsNone(grades.percent_scale(UK))


class UkListTests(unittest.TestCase):
    def test_her_table_says_her_class(self) -> None:
        f = answer(
            "What degree classification have you achieved or do you expect?", UK, tables=[UK_TABLE]
        )
        self.assertEqual(
            (f["kind"], f["value"], f["source"]),
            ("choice", "Lower Second Class (2:2)", "profile:education.gpa"),
        )
        self.assertEqual((f["flag"], f["confidence"]), ("a_valider", "medium"))
        for part in ("4.61 / 6", "mon école", "Lower Second Class (2:2)"):
            self.assertIn(part, f["advice"]["why"])

    def test_the_words_of_a_real_form(self) -> None:
        real = [
            "First-Class Honours (UK)",
            "Upper Second-Class Honours (UK)",
            "Lower Second-Class Honours (UK)",
            "Third-Class Honours (UK)",
        ]
        f = answer("Degree classification", real, gpa="5.3 / 6", tables=[UK_TABLE])
        self.assertEqual(f["value"], "First-Class Honours (UK)")

    def test_without_her_table_nothing_is_converted(self) -> None:
        f = answer("Expected degree classification", UK)
        self.assertEqual((f["kind"], f["value"], f["flag"]), ("unknown", "", "a_remplir"))
        self.assertIn("table", f["advice"]["why"])
        self.assertIn("4.61 / 6", f["advice"]["why"])
        # Une table vers une autre échelle ne vaut pas pour celle-ci.
        g = answer("Expected degree classification", UK, tables=[PERCENT_TABLE])
        self.assertEqual(g["value"], "")

    def test_a_grade_below_her_table_or_a_class_the_list_does_not_offer(self) -> None:
        low = answer("Degree classification", UK, gpa="3.5 / 6", tables=[UK_TABLE])
        self.assertEqual(low["value"], "")
        self.assertIn("table", low["advice"]["why"])
        # La liste n'a pas sa mention : rien d'approchant n'est choisi.
        short = answer("Degree classification", ["First", "2:1", "Other"], tables=[UK_TABLE])
        self.assertEqual(short["value"], "")

    def test_without_a_grade_in_the_profile_she_is_told_so(self) -> None:
        f = answer("Degree classification", UK, gpa=None, tables=[UK_TABLE])
        self.assertEqual(f["value"], "")
        self.assertIn("moyenne", f["advice"]["why"])

    def test_her_own_answer_is_never_replaced(self) -> None:
        f = answer(
            "Degree classification",
            UK,
            tables=[UK_TABLE],
            value="First Class Honours (1st)",
            edited=True,
            kind="choice",
        )
        self.assertEqual(f["value"], "First Class Honours (1st)")

    def test_a_list_about_something_else_is_left_alone(self) -> None:
        years = ["First year", "Second year", "Third year"]
        f = answer("Which year of your degree are you in?", years, tables=[UK_TABLE])
        self.assertEqual((f["value"], f["source"]), ("", "(aucune source)"))
        self.assertNotIn("advice", f)
        # Les notes du lycée ne sont pas la moyenne de ses études.
        school = answer("High school grades (A-levels or equivalent)", UK, tables=[UK_TABLE])
        self.assertNotEqual(school["source"], "profile:education.gpa")
        # Une question que le planificateur a déjà expliquée garde sa raison.
        told = answer(
            "Postgraduate degree classification",
            UK,
            tables=[UK_TABLE],
            advice={"why": "Tu ne prépares pas ce diplôme."},
        )
        self.assertEqual(told["advice"]["why"], "Tu ne prépares pas ce diplôme.")


class MixedListTests(unittest.TestCase):
    """Une liste qui mêle mentions britanniques et tranches de GPA (le vrai formulaire du
    premier envoi) : les tranches gardent leur règle ; sa table de mentions ajoute sa mention
    en tête des autres réponses possibles."""

    MIXED = [
        "First-Class Honours (UK)",
        "Upper Second-Class Honours (UK)",
        "Lower Second-Class Honours (UK)",
        "< 3.0",
        "3.01 - 3.50",
        "3.51 - 4.0",
    ]
    SCALES = ["0.0 - 4.0", "UK Grading Scale"]

    def both(self, tables=()) -> tuple[dict, dict]:
        band = field("What is your overall college/university GPA?", self.MIXED)
        scale = field(
            "Please select the corresponding GPA scale:", self.SCALES, key="q2", survey_key="q2"
        )
        fill.grades_block(
            [band, scale], {"education": {"gpa": "4.61 / 6", "gpa_tables": list(tables)}}
        )
        return band, scale

    def test_without_a_class_table_the_brackets_answer_as_before(self) -> None:
        band, scale = self.both()
        self.assertEqual((band["value"], scale["value"]), ("3.01 - 3.50", "0.0 - 4.0"))
        self.assertNotIn("choices", band["advice"])

    def test_her_class_table_offers_her_class_first_with_its_scale(self) -> None:
        band, _scale = self.both([UK_TABLE])
        self.assertEqual(band["value"], "3.01 - 3.50")
        self.assertEqual(
            band["advice"]["choices"][0],
            {
                "label": "Avec ta table de mentions : « Lower Second-Class Honours (UK) »",
                "value": "Lower Second-Class Honours (UK)",
                "also": {"q2": "UK Grading Scale"},
            },
        )


class PercentTests(unittest.TestCase):
    def test_her_table_places_her_average_in_the_percent_brackets(self) -> None:
        # 4.61 sur 6, entre (4 → 50) et (5 → 70) : 62,2 %.
        f = answer("What is your current average grade (%)?", PERCENT, tables=[PERCENT_TABLE])
        self.assertEqual((f["kind"], f["value"], f["flag"]), ("choice", "60% - 69%", "a_valider"))
        self.assertIn("mon école", f["advice"]["why"])
        self.assertIn("62.2", f["advice"]["why"])

    def test_a_percentage_is_never_a_proportion(self) -> None:
        # 4.61 / 6 = 76,8 % « à la proportion » : faux pour une échelle où 4 est la note de passage.
        f = answer("What is your current average grade (%)?", PERCENT)
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        self.assertIn("table", f["advice"]["why"])
        self.assertNotIn("76", f["advice"]["why"])
        self.assertNotIn("choices", f["advice"])

    def test_percent_brackets_without_the_sign_are_still_percentages(self) -> None:
        # Relecture : « 70+ / 60 - 69 » sans « % » passait pour une échelle sur 69, convertie à
        # la proportion. Aucune échelle de notes ne monte aussi haut sans être un pourcentage.
        bare = ["Below 50", "50 - 59", "60 - 69", "70+"]
        self.assertEqual(grades.percent_scale(bare), 100)
        f = answer("What is your GPA or average grade?", bare)
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        self.assertIn("table", f["advice"]["why"])
        g = answer("What is your GPA or average grade?", bare, tables=[PERCENT_TABLE])
        self.assertEqual(g["value"], "60 - 69")
        # Une échelle sur 20 ou sur 10 n'est pas un pourcentage.
        self.assertIsNone(
            grades.percent_scale(["Below 10", "10 - 12", "12 - 14", "14 - 16", "16+"])
        )
        self.assertIsNone(grades.percent_scale(["6.0 - 7.0", "7.0 - 8.0", "8.0 - 10.0"]))

    def test_a_grade_already_in_percent_needs_no_table(self) -> None:
        f = answer("What is your current average grade (%)?", PERCENT, gpa="72 / 100")
        self.assertEqual(f["value"], "70% - 79%")

    def test_other_numeric_scales_keep_their_rule(self) -> None:
        # Les échelles de GPA (4.0, 5.0) gardent la règle d'avant : table d'abord, proportion dite.
        gpa = ["2.5 - 2.99", "3.0 - 3.49", "3.5 - 4.0"]
        f = answer("What is your GPA?", gpa, gpa="5.4 / 6")
        self.assertEqual((f["value"], f["flag"]), ("3.5 - 4.0", "a_valider"))
        self.assertIn("proportion", f["advice"]["why"])


if __name__ == "__main__":
    unittest.main()
