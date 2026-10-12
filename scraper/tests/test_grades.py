"""Conversion de moyenne : de l'échelle DÉCLARÉE dans le profil vers celles que propose le
formulaire (rien n'est propre à une école ni à un employeur). Les options sont celles d'un vrai
formulaire (HRT, relevé le 09/10) ; chaque attendu est calculé à la main : valeur × échelle
cible ÷ échelle source, puis la tranche qui la contient."""

from __future__ import annotations

import unittest

from apply import grades

# Options réelles de la question « What is your overall college/university GPA? » …
BRACKETS = [
    "First-Class Honours (UK)",
    "Upper Second-Class Honours (UK)",
    "Lower Second-Class Honours (UK)",
    "Third-Class Honours (UK)",
    "< 3.0",
    "3.01 - 3.25",
    "3.26 - 3.50",
    "3.51 - 3.75",
    "3.76 - 4.0",
    "4.01 - 4.25",
    "4.26 - 4.50",
    "4.51 - 4.75",
    "4.76 - 5.0",
    "I'm a first year and do not have a GPA",
]
# … et de « Please select the corresponding GPA scale: ».
SCALES = ["0.0 - 4.0", "0.0 - 5.0", "UK Grading Scale"]


class ParseTests(unittest.TestCase):
    def test_a_grade_with_its_scale_however_it_is_written(self) -> None:
        for raw, scale in (
            ("5.4 / 6", None),
            ("5,4/6", None),
            ("5.4 sur 6", None),
            ("5.4 out of 6.0", None),
            (5.4, 6),
            ("5.4", "6"),
            ("5.4", "0 - 6"),
            ("5.4", "1-6"),
        ):
            with self.subTest(raw=raw, scale=scale):
                g = grades.parse(raw, scale)
                self.assertEqual((g.value, g.scale), (5.4, 6.0))

    def test_without_a_scale_there_is_a_value_but_nothing_to_convert(self) -> None:
        g = grades.parse("5.4", None)
        self.assertEqual((g.value, g.scale), (5.4, None))

    def test_what_is_not_a_grade(self) -> None:
        for raw, scale in (
            ("", None),
            (None, None),
            ("très bien", None),
            ("7 / 6", None),
            ("5.4", "0"),
        ):
            with self.subTest(raw=raw):
                self.assertIsNone(grades.parse(raw, scale))

    def test_the_scales_a_form_offers(self) -> None:
        self.assertEqual(grades.scales(SCALES), [("0.0 - 4.0", 4.0), ("0.0 - 5.0", 5.0)])
        self.assertEqual(
            grades.scales(["4.0", "Out of 10", "Percentage (0-100)", "Other"]),
            [("4.0", 4.0), ("Out of 10", 10.0), ("Percentage (0-100)", 100.0)],
        )


class ConvertTests(unittest.TestCase):
    def propose(self, raw, scale=None, brackets=BRACKETS, scale_options=SCALES):
        return grades.propose(grades.parse(raw, scale), brackets, scale_options)

    def test_the_default_is_the_offered_scale_closest_to_the_source(self) -> None:
        # 5.4 sur 6 : sur 5 → 4.5 (tranche 4.26 - 4.50) ; sur 4 → 3.6 (tranche 3.51 - 3.75).
        first, second = self.propose("5.4 / 6")
        self.assertEqual(
            (first.scale_option, first.target, first.converted, first.option),
            ("0.0 - 5.0", 5.0, 4.5, "4.26 - 4.50"),
        )
        self.assertEqual(
            (second.scale_option, second.target, second.converted, second.option),
            ("0.0 - 4.0", 4.0, 3.6, "3.51 - 3.75"),
        )

    def test_a_grade_already_on_an_offered_scale_is_not_converted(self) -> None:
        first = self.propose("3.7 / 4")[0]
        self.assertEqual(
            (first.scale_option, first.converted, first.option, first.same_scale),
            ("0.0 - 4.0", 3.7, "3.51 - 3.75", True),
        )
        # Sur 5 aussi, sans passer par 4.
        self.assertEqual(self.propose("4.8 / 5")[0].option, "4.76 - 5.0")

    def test_other_source_scales(self) -> None:
        # 16 sur 20 : sur 5 → 4.0 → « 3.76 - 4.0 » ; sur 4 → 3.2 → « 3.01 - 3.25 ».
        by_scale = {p.scale_option: p for p in self.propose("16 / 20")}
        self.assertEqual(
            (by_scale["0.0 - 5.0"].converted, by_scale["0.0 - 5.0"].option), (4.0, "3.76 - 4.0")
        )
        self.assertEqual(
            (by_scale["0.0 - 4.0"].converted, by_scale["0.0 - 4.0"].option), (3.2, "3.01 - 3.25")
        )
        # 85 sur 100 : la plus proche de 100 parmi 4 et 5 est 5 → 4.25 → « 4.01 - 4.25 ».
        self.assertEqual(self.propose("85 / 100")[0].option, "4.01 - 4.25")

    def test_below_the_lowest_bracket_and_between_two_brackets(self) -> None:
        # 4 sur 6 → 2.67 sur 4 : sous la première tranche.
        low = {p.scale_option: p for p in self.propose("4 / 6")}["0.0 - 4.0"]
        self.assertEqual((low.converted, low.option), (2.67, "< 3.0"))
        # 3.253 tombe entre « 3.01 - 3.25 » et « 3.26 - 3.50 » : la plus proche.
        self.assertEqual(self.propose("3.253 / 4")[0].option, "3.01 - 3.25")
        self.assertEqual(self.propose("3.258 / 4")[0].option, "3.26 - 3.50")

    def test_a_conversion_never_lands_above_its_scale(self) -> None:
        # Sur l'échelle 0 - 4, les tranches au-dessus de 4.0 n'existent pas.
        top = {p.scale_option: p for p in self.propose("6 / 6")}["0.0 - 4.0"]
        self.assertEqual((top.converted, top.option), (4.0, "3.76 - 4.0"))

    def test_without_a_scale_question_the_brackets_say_the_scale(self) -> None:
        only_four = ["< 3.0", "3.0 - 3.49", "3.5 - 3.79", "3.8 - 4.0"]
        (p,) = grades.propose(grades.parse("5.4 / 6"), only_four, None)
        self.assertEqual(
            (p.scale_option, p.target, p.converted, p.option), (None, 4.0, 3.6, "3.5 - 3.79")
        )

    def test_nothing_to_propose_without_a_source_scale_or_numeric_brackets(self) -> None:
        self.assertEqual(grades.propose(grades.parse("5.4", None), BRACKETS, SCALES), [])
        self.assertEqual(
            grades.propose(grades.parse("5.4 / 6"), ["Pass", "Merit", "Distinction"], None), []
        )
        self.assertEqual(grades.propose(None, BRACKETS, SCALES), [])

    def test_a_grade_reads_back_the_way_people_write_it(self) -> None:
        self.assertEqual(grades.parse("5.40 / 6.0").text(), "5.4 / 6")
        self.assertEqual(grades.parse("16/20").text(), "16 / 20")
        self.assertEqual(grades.parse("3.75", None).text(), "3.75")


class TableTests(unittest.TestCase):
    """Une échelle exigeante est sous-estimée par la proportion (4.61 sur 6 → 3.07 sur 4). La
    personne peut déclarer la table de conversion reconnue pour SON échelle : des points
    (note d'origine → note convertie), reliés en ligne droite. Rien n'est codé ici pour un pays."""

    TABLE = [
        {"name": "barème de mon université", "to": 4, "points": [[6, 4.0], [5, 3.6], [4, 3.0]]}
    ]

    def test_a_declared_table_is_read_or_ignored_never_guessed(self) -> None:
        (t,) = grades.tables(self.TABLE)
        self.assertEqual(
            (t.name, t.to, t.points),
            ("barème de mon université", 4.0, ((4.0, 3.0), (5.0, 3.6), (6.0, 4.0))),
        )
        for junk in (
            None,
            "",
            [],
            "table",
            [{"name": "x"}],
            [{"to": 4, "points": [[6, 4.0]]}],
            [{"to": 4, "points": "6→4"}],
            [{"to": 0, "points": [[6, 4], [4, 2]]}],
        ):
            self.assertEqual(grades.tables(junk), [], junk)
        # Un nom manquant n'empêche pas de s'en servir ; un point au-dessus de l'échelle, si.
        self.assertEqual(grades.tables([{"to": 4, "points": [[6, 4], [4, 2]]}])[0].name, "")
        self.assertEqual(grades.tables([{"to": 4, "points": [[6, 4.5], [4, 2]]}]), [])

    def test_the_table_comes_first_and_the_proportion_stays_offered(self) -> None:
        got = grades.propose(grades.parse("4.61 / 6"), BRACKETS, SCALES, grades.tables(self.TABLE))
        # Entre 4 (→ 3.0) et 5 (→ 3.6) : 3.0 + 0.61 × 0.6 = 3.37.
        self.assertEqual(
            [(p.method, p.scale_option, p.converted, p.option) for p in got],
            [
                ("barème de mon université", "0.0 - 4.0", 3.37, "3.26 - 3.50"),
                (None, "0.0 - 5.0", 3.84, "3.76 - 4.0"),
                (None, "0.0 - 4.0", 3.07, "3.01 - 3.25"),
            ],
        )

    def test_a_table_only_speaks_inside_its_points_and_for_its_scale(self) -> None:
        table = grades.tables(self.TABLE)
        # Sous le plus bas point déclaré : la table ne dit rien — la proportion seule.
        self.assertEqual(
            [p.method for p in grades.propose(grades.parse("3.5 / 6"), BRACKETS, SCALES, table)],
            [None, None],
        )
        # Au point exact, et au sommet.
        by = {p.method: p for p in grades.propose(grades.parse("6 / 6"), BRACKETS, SCALES, table)}
        self.assertEqual(
            (by["barème de mon université"].converted, by["barème de mon université"].option),
            (4.0, "3.76 - 4.0"),
        )
        # Une table vers 4 ne sert pas un formulaire qui ne propose que 5.
        self.assertEqual(
            [
                p.method
                for p in grades.propose(grades.parse("5 / 6"), BRACKETS, ["0.0 - 5.0"], table)
            ],
            [None],
        )
        # Déjà sur l'échelle du formulaire : ni table ni proportion.
        self.assertEqual(
            [p.method for p in grades.propose(grades.parse("3.7 / 4"), BRACKETS, SCALES, table)][0],
            None,
        )


class ExplainTests(unittest.TestCase):
    """Le champ libre « écris ta moyenne sans conversion, avec son échelle et ce qui aide à la
    lire » : ce que le profil en dit, rien d'autre."""

    def test_what_the_profile_says_and_nothing_else(self) -> None:
        g = grades.parse("4.61 / 6")
        self.assertEqual(grades.explain(g), "4.61 / 6")
        self.assertEqual(grades.explain(g, pass_mark=4), "4.61 / 6 (pass mark: 4)")
        self.assertEqual(
            grades.explain(g, pass_mark="4", best="6 in Linear Algebra, 5.75 in Analysis II"),
            "4.61 / 6 (pass mark: 4). Best grades: 6 in Linear Algebra, 5.75 in Analysis II",
        )
        self.assertEqual(
            grades.explain(g, best="  6 in Linear Algebra. "),
            "4.61 / 6. Best grades: 6 in Linear Algebra",
        )
        self.assertEqual(
            grades.explain(grades.parse("5.4", None), pass_mark=4), "5.4 (pass mark: 4)"
        )
        self.assertEqual(grades.explain(g, pass_mark="À REMPLIR", best=""), "4.61 / 6")
        self.assertEqual(
            grades.explain(g, pass_mark=4, french=True, best="6 en Analyse"),
            "4.61 / 6 (note de passage : 4). Meilleures notes : 6 en Analyse",
        )
        self.assertIsNone(grades.explain(None, pass_mark=4))


if __name__ == "__main__":
    unittest.main()
