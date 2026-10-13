"""Les langages de programmation viennent du profil (test réel du 13/10, point 26).

Constat : seul « Python » coché, alors que la personne en pratique sept — le profil n'avait pas
de place pour eux. Désormais `skills.programming_languages` : sur une question à choix multiple,
TOUT ce qui correspond est coché ; dans un champ libre, sa liste telle quelle ; sur un choix
unique (« lequel préfères-tu ? »), rien n'est choisi à sa place — même quand un seul de ses
langages est dans la liste : une préférence n'est pas un fait de son profil. Un langage n'en est
jamais un autre : « Java » n'est pas « JavaScript », « C » n'est ni « C++ » ni « C# ». Profil
fictif.
"""

from __future__ import annotations

import unittest

from apply import cloud, skills
from apply import profile as prof
from tests.copilot_forms import one, question, resolve
from tests.test_copilot_asks import left_to_her
from tests.test_copilot_fill_all import Model, profile

MINE = ["Python", "TypeScript", "JavaScript", "Java", "C", "C++", "SQL", "Verilog", "Assembly"]
SOURCE = "profile:skills.programming_languages"
ASKED = "Which programming languages are you proficient in? (Select all that apply)"


def coder(languages: list[str] | None = None) -> dict:
    p = profile()
    p["skills"] = {"programming_languages": MINE if languages is None else languages}
    return p


def many(key: str, label: str, options: list[str], **more) -> dict:
    return question(
        key, label, options, type="multi_value_multi_select", widget="checkbox_group", **more
    )


class EverythingThatMatchesIsTickedTests(unittest.TestCase):
    OPTIONS = ["C#", "C++", "Go", "Java", "JavaScript", "Python", "Rust", "SQL", "Other"]

    def test_every_language_she_declared_is_ticked_and_no_other(self) -> None:
        f = one(coder(), many("langs", ASKED, self.OPTIONS))
        self.assertEqual(f["value"], ["C++", "Java", "JavaScript", "Python", "SQL"])
        self.assertEqual(
            (f["kind"], f["source"], f["confidence"], f["flag"]), ("choice", SOURCE, "high", None)
        )
        self.assertNotIn("advice", f)

    def test_the_model_that_ticked_python_alone_is_no_longer_consulted(self) -> None:
        # Le modèle du 13/10 ne cochait que « Python » : il n'est plus consulté.
        model = Model({"": ("Python", "Le plus courant.", [])})
        f = one(coder(), many("langs", ASKED, self.OPTIONS), llm=model)
        self.assertGreater(len(f["value"]), 1)
        self.assertEqual(model.prompts, [])

    def test_a_language_is_never_taken_for_another(self) -> None:
        # Elle déclare Java et C : ni JavaScript, ni C++, ni C#, ni Objective-C.
        f = one(
            coder(["Java", "C"]),
            many("langs", ASKED, ["C", "C#", "C++", "Java", "JavaScript", "Objective-C"]),
        )
        self.assertEqual(f["value"], ["C", "Java"])
        # Et l'inverse : JavaScript seul ne coche pas Java.
        f = one(coder(["JavaScript"]), many("langs", ASKED, ["Java", "JavaScript", "Python"]))
        self.assertEqual(f["value"], ["JavaScript"])

    def test_the_names_forms_give_to_a_language(self) -> None:
        options = [
            "C / C++",
            "Golang",
            "JS / TS",
            "Python 3",
            "Structured Query Language (SQL)",
            "x86 Assembly",
        ]
        f = one(coder(), many("langs", ASKED, options))
        self.assertEqual(
            f["value"],
            ["C / C++", "JS / TS", "Python 3", "Structured Query Language (SQL)", "x86 Assembly"],
        )

    def test_a_language_the_code_does_not_know_still_matches_its_own_name(self) -> None:
        f = one(
            coder(["Python", "Brainfuck"]),
            many("langs", ASKED, ["Brainfuck", "Python", "Whitespace"]),
        )
        self.assertEqual(f["value"], ["Brainfuck", "Python"])

    def test_an_option_that_names_a_language_she_did_not_declare_is_to_check(self) -> None:
        # « Java or Kotlin » : elle a Java, pas Kotlin — cochée, mais à relire, avec sa raison.
        f = one(coder(["Java"]), many("langs", ASKED, ["Java or Kotlin", "Python", "Go"]))
        self.assertEqual(
            (f["value"], f["confidence"], f["flag"]), (["Java or Kotlin"], "medium", "a_valider")
        )
        self.assertIn("Kotlin", f["advice"]["why"])

    def test_none_of_hers_in_the_list(self) -> None:
        f = one(coder(["Verilog"]), many("langs", ASKED, ["Go", "Rust", "Other"]))
        left_to_her(self, f)
        self.assertIn("Verilog", f["advice"]["why"])

    def test_a_profile_without_languages_is_asked_and_says_where_to_put_them(self) -> None:
        f = one(profile(), many("langs", ASKED, self.OPTIONS), llm=Model({"": ("Python", "x", [])}))
        left_to_her(self, f)
        self.assertIn("Réglages", f["advice"]["why"])
        self.assertEqual(f["source"], SOURCE)

    def test_what_she_ticked_herself_is_never_touched(self) -> None:
        q = many("langs", ASKED, self.OPTIONS)
        first = resolve(coder(), [q])
        mine = first["langs"]
        mine.update(value=["Python"], edited=True, source="ben")
        again = resolve(coder(), [q], previous={"fields": list(first.values())})
        self.assertEqual(again["langs"]["value"], ["Python"])


class WhatAsksForProgrammingLanguagesTests(unittest.TestCase):
    CODE = ["Python", "Java", "C++", "Go"]

    def test_the_list_itself_says_it_when_the_label_does_not(self) -> None:
        # « Languages » au-dessus d'une liste de langages : pas des langues parlées.
        f = one(coder(), many("l", "Languages", self.CODE))
        self.assertEqual(f["value"], ["Python", "Java", "C++"])

    def test_spoken_languages_are_another_question(self) -> None:
        p = coder()
        p["spoken_languages"] = ["French", "English"]
        f = one(p, many("l", "Which languages do you speak?", ["English", "French", "German"]))
        self.assertNotEqual(f.get("source"), SOURCE)
        self.assertNotIn("Python", str(f["value"]))
        # Ni un libellé de code au-dessus d'une liste qui n'en est pas une.
        f = one(
            coder(), many("l", "Programming experience", ["0-1 years", "1-3 years", "3+ years"])
        )
        self.assertNotEqual(f.get("source"), SOURCE)

    def test_a_label_or_a_list_of_languages_makes_the_question_nothing_else_does(self) -> None:
        self.assertTrue(skills.asked("Programming language(s)", ["Python", "Other"]))
        self.assertTrue(skills.asked("Langages de programmation maîtrisés", []))
        self.assertTrue(skills.asked("Technical skills", ["Python", "SQL", "Excel"]))
        self.assertFalse(skills.asked("Languages", ["English", "French"]))
        self.assertFalse(
            skills.asked(
                "Which language would you like to be interviewed in?", ["English", "French"]
            )
        )
        self.assertFalse(skills.asked("Why do you like programming?", []))


class AnAnswerAlreadyGivenTests(unittest.TestCase):
    """Après la fusion de la série de 9 (#38) : une liste qui mêle langues parlées et langages
    est d'abord une liste de langues. Ce module complète ce que le profil n'a pas su dire ; il
    ne remplace jamais la réponse d'une autre règle."""

    def test_spoken_languages_ticked_by_their_own_rule_are_not_replaced(self) -> None:
        p = coder()
        p["spoken_languages"] = ["French", "English"]
        options = ["English", "French", "German", "Spanish", "Python", "Java"]
        f = one(p, many("l", "Languages", options))
        self.assertEqual(sorted(f["value"]), ["English", "French"])
        self.assertEqual(f["source"], "profile:spoken_languages")


class AnOptionThatOnlyMentionsALanguageTests(unittest.TestCase):
    """Relecture du 13/10 : une option qui CITE un langage n'en est pas forcément un — « I have
    no experience in Python or Java » était cochée, sûre. Une option compte quand elle n'est
    QUE des langages (« C / C++ », « Python 3 », « Java or Kotlin »)."""

    def test_a_sentence_about_a_language_is_not_ticked(self) -> None:
        options = ["Python", "Java", "I have no experience in Python or Java", "Java - none"]
        f = one(coder(), many("l", ASKED, options))
        self.assertEqual(f["value"], ["Python", "Java"])

    def test_a_word_that_looks_like_a_language_is_not_one(self) -> None:
        for option in (
            "C-level stakeholder management",
            "Ruby on Rails",
            "Go-to-market strategy",
            "R&D",
            "Swift delivery of projects",
        ):
            with self.subTest(option=option):
                self.assertEqual(skills.languages_of(option), [])
        for option, names in (
            ("C / C++", ["C", "C++"]),
            ("Python 3", ["Python"]),
            ("x86 Assembly", ["Assembly"]),
            ("Java or Kotlin", ["Java", "Kotlin"]),
            ("SQL, PL/SQL", ["SQL", "PL/SQL"]),
            ("Structured Query Language (SQL)", ["SQL"]),
            ("JavaScript (ES6+)", ["JavaScript"]),
        ):
            with self.subTest(option=option):
                self.assertEqual(skills.languages_of(option), names)

    def test_a_list_of_teams_or_stacks_is_not_a_list_of_languages(self) -> None:
        teams = ["Python / Django backend team", "Java platform team", "C++ trading systems"]
        f = one(coder(), many("t", "Which tech stack are you most interested in?", teams))
        self.assertNotEqual(f.get("source"), SOURCE)
        self.assertIn(f["value"], ("", None, []))

    def test_what_she_would_like_is_not_what_she_knows(self) -> None:
        # Une envie n'est pas un fait de son profil : rien n'est coché.
        code = ["Python", "Java", "C++", "Go"]
        for label in (
            "Which programming languages are you most interested in learning?",
            "Which programming languages would you like to work with?",
        ):
            with self.subTest(label=label):
                f = one(coder(), many("l", label, code))
                self.assertIn(f["value"], ("", None, []))

    def test_her_strongest_language_is_asked_in_a_free_field_too(self) -> None:
        for label in (
            "What is your strongest programming language?",
            "Preferred programming language for the interview",
        ):
            with self.subTest(label=label):
                f = one(coder(), question("l", label))
                left_to_her(self, f)
                self.assertEqual(f["source"], SOURCE)


class OneChoiceTests(unittest.TestCase):
    LABEL = "Which programming language do you prefer for your coding interview?"

    def test_several_of_hers_in_the_list_she_chooses(self) -> None:
        model = Model({"": ("Python", "x", [])})
        f = one(coder(), question("l", self.LABEL, ["C++", "Go", "Java", "Python"]), llm=model)
        left_to_her(self, f)
        self.assertEqual(model.prompts, [])
        # La raison nomme ses langages parmi les options ; aucun n'est choisi à sa place.
        for hers in ("C++", "Java", "Python"):
            self.assertIn(hers, f["advice"]["why"])
        self.assertNotIn("Go", f["advice"]["why"])

    def test_even_the_only_one_she_knows_in_the_list_is_not_chosen_for_her(self) -> None:
        # Lequel elle PRÉFÈRE n'est pas un fait de son profil (règle « il ne devine pas ») : la
        # question lui est posée, et la raison dit lequel des siens la liste propose.
        f = one(coder(), question("l", self.LABEL, ["Go", "Python", "Rust"]))
        left_to_her(self, f)
        self.assertIn("« Python »", f["advice"]["why"])
        self.assertEqual(f["options"], ["Go", "Python", "Rust"])


class AFreeFieldTests(unittest.TestCase):
    def test_her_list_as_she_wrote_it(self) -> None:
        f = one(coder(), question("l", "List the programming languages you are comfortable with"))
        self.assertEqual(
            f["value"], "Python, TypeScript, JavaScript, Java, C, C++, SQL, Verilog, Assembly"
        )
        self.assertEqual((f["kind"], f["source"]), ("known", SOURCE))
        area = question("l", "Programming languages", type="textarea", widget="textarea")
        self.assertEqual(one(coder(), area)["value"].split(", ")[0], "Python")

    def test_an_essay_about_programming_is_not_a_list_of_languages(self) -> None:
        essay = question(
            "l",
            "Tell us about a project where you chose a programming language and why",
            type="textarea",
            widget="textarea",
        )
        self.assertNotEqual(one(coder(), essay).get("source"), SOURCE)


class TheProfileCarriesThemTests(unittest.TestCase):
    """Le fait a sa place dans le profil, pour tous les comptes : le fichier local (liste
    blanche) comme le profil saisi dans Réglages (base)."""

    def test_the_local_profile_file_may_declare_them(self) -> None:
        p = coder()
        self.assertIs(prof.closed_profile(p), p)
        # Rien d'autre ne s'y glisse sous le même toit.
        p["skills"]["salary_expectation"] = "100k"
        with self.assertRaises(prof.ProfileNotAllowed):
            prof.closed_profile(p)

    def test_an_account_profile_from_the_base_reaches_the_brain(self) -> None:
        row = {
            "data": {"identity": {"first_name": "Ada"}, "skills": {"programming_languages": MINE}}
        }
        loaded, _bank, _documents = cloud.profile_from_rows(row, None, user_id="user-1", key=None)
        self.assertEqual(skills.declared(loaded), MINE)

    def test_what_is_not_a_list_of_names_is_no_language(self) -> None:
        for raw in (None, "Python", {"0": "Python"}, ["", "À REMPLIR", None]):
            p = profile()
            p["skills"] = {"programming_languages": raw}
            self.assertEqual(skills.declared(p), [], raw)
        self.assertEqual(skills.declared(coder(["Python", "Python", " C++ "])), ["Python", "C++"])


if __name__ == "__main__":
    unittest.main()
