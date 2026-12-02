"""Remplissage des dossiers — les cases « langues » (série du 13/10, point 19).

Constat : sur le formulaire Palantir (Lever), aucune case de « Language Skill(s) (Check all
that apply) » n'était cochée alors que le profil dit ses langues. Le libellé n'était pas
reconnu. Les options ci-dessous sont celles du vrai formulaire enregistré
(extension/bench/fixtures/lever/palantir-swe-intern).

Une langue n'est jamais devinée : seules celles du profil sont cochées, et seulement quand une
option les dit sans équivoque.
"""

from __future__ import annotations

import copy
import unittest

from apply import languages
from apply.planner import Planner, Question
from tests.test_apply_pinterest import PROFILE

PALANTIR = [
    "English (ENG)",
    "Spanish (SPA)",
    "French (FRA)",
    "German (DEU)",
    "Japanese (JPN)",
    "Cantonese (CANT)",
    "Mandarin (MAN)",
    "Dutch (NLD)",
    "Hindi (HIN)",
    "Arabic (ARA)",
    "Danish (DAN)",
    "Turkish (TUR)",
    "Portuguese (POR)",
    "Hebrew (HEB)",
    "Swedish (SWE)",
    "Norwegian (NOR)",
    "Italian (ITA)",
    "Korean (KOR)",
    "American Sign Language (ASL)",
    "British Sign Language (BSL)",
    "Choose not to disclose",
    "Polish",
    "Other",
]
MULTI, SELECT = "multi_value_multi_select", "multi_value_single_select"
JOB = {"title": "Software Engineer Intern", "company": "Palantir", "location": "London, UK"}


def ask(label: str, options: list[str], *, spoken: list[str], kind: str = MULTI) -> dict:
    profile = copy.deepcopy(PROFILE)
    profile["spoken_languages"] = spoken
    q = Question(label=label, name="q", type=kind, required=True, options=list(options))
    return Planner(profile, {}, llm=None).field_for(q, JOB)


class LanguageNamesTests(unittest.TestCase):
    def test_a_language_is_read_whatever_the_way_it_is_written(self) -> None:
        for written in ("French", "français", "Francais", "FR", "fra", "French (native)"):
            self.assertEqual(languages.canonical(written), "french", written)
        self.assertEqual(languages.canonical("Hébreu"), "hebrew")
        self.assertEqual(languages.canonical("Deutsch"), "german")
        self.assertEqual(languages.canonical("English - fluent"), "english")

    def test_what_is_not_a_language_is_not_one(self) -> None:
        for other in ("Python", "Other", "Choose not to disclose", "", "C++", "Polish notation"):
            self.assertIsNone(languages.canonical(other), other)
        # Une langue des signes n'est pas la langue parlée dont elle porte le nom.
        self.assertIsNone(languages.canonical("American Sign Language (ASL)"))
        self.assertIsNone(languages.canonical("British Sign Language (BSL)"))

    def test_the_options_of_the_languages_of_the_profile(self) -> None:
        spoken = ["French", "English", "Hebrew", "Spanish"]
        self.assertEqual(
            languages.options_for(spoken, PALANTIR),
            ["French (FRA)", "English (ENG)", "Hebrew (HEB)", "Spanish (SPA)"],
        )
        # Dans la langue de la personne, la même réponse.
        self.assertEqual(
            languages.options_for(["Français", "anglais", "hébreu"], PALANTIR),
            ["French (FRA)", "English (ENG)", "Hebrew (HEB)"],
        )

    def test_a_language_two_options_could_say_is_left_to_the_person(self) -> None:
        # « Chinese » : mandarin ou cantonais ? Le profil ne le dit pas.
        self.assertEqual(languages.options_for(["Chinese", "English"], PALANTIR), ["English (ENG)"])
        self.assertEqual(languages.options_for(["Mandarin"], PALANTIR), ["Mandarin (MAN)"])
        # Une langue que la liste ne propose pas n'est pas rangée sous « Other ».
        self.assertEqual(languages.options_for(["Romanian"], PALANTIR), [])

    def test_a_list_is_a_list_of_languages_when_its_options_are(self) -> None:
        self.assertTrue(languages.is_language_list(PALANTIR))
        self.assertTrue(languages.is_language_list(["English", "Français", "Deutsch"]))
        self.assertFalse(languages.is_language_list(["Python", "Java", "C++", "Go"]))
        self.assertFalse(languages.is_language_list(["Native", "Fluent", "Intermediate", "Basic"]))
        self.assertFalse(languages.is_language_list(["Yes", "No"]))


class PlannerTests(unittest.TestCase):
    def test_the_boxes_of_the_palantir_form_are_those_of_the_profile(self) -> None:
        f = ask(
            "Language Skill(s) (Check all that apply)",
            PALANTIR,
            spoken=["French", "English", "Hebrew", "Spanish"],
        )
        self.assertEqual(
            f["value"], ["French (FRA)", "English (ENG)", "Hebrew (HEB)", "Spanish (SPA)"]
        )
        self.assertEqual(
            (f["kind"], f["source"], f["flag"]), ("choice", "profile:spoken_languages", None)
        )

    def test_other_ways_to_ask_the_same_thing(self) -> None:
        for label in (
            "Which languages do you speak?",
            "Languages",
            "What languages are you fluent in?",
            "Language proficiency (select all that apply)",
            "Langues maîtrisées",
            "Sprachkenntnisse",
        ):
            f = ask(label, PALANTIR, spoken=["French", "English"])
            self.assertEqual(f["value"], ["French (FRA)", "English (ENG)"], label)

    def test_a_profile_without_languages_leaves_the_question_to_the_person(self) -> None:
        f = ask("Language Skill(s) (Check all that apply)", PALANTIR, spoken=[])
        self.assertEqual((f["kind"], f["value"], f["flag"]), ("unknown", [], "a_remplir"))
        self.assertEqual(f["source"], "profile:spoken_languages")
        self.assertIn("langues", f["advice"]["why"])

    def test_programming_languages_are_not_spoken_languages(self) -> None:
        coding = ["Python", "Java", "C++", "Go", "English"]
        f = ask("Programming languages (check all that apply)", coding, spoken=["English"])
        self.assertNotEqual(f.get("source"), "profile:spoken_languages")
        self.assertNotIn("English", f.get("value") or [])

    def test_a_level_question_is_not_answered_from_the_list_of_languages(self) -> None:
        levels = ["Native", "Fluent", "Intermediate", "Basic"]
        f = ask("English language proficiency", levels, spoken=["English"], kind=SELECT)
        self.assertNotEqual(f.get("source"), "profile:spoken_languages")
        self.assertIn(f["value"], ("", [], None))

    def test_a_single_choice_among_languages_is_never_picked_for_her(self) -> None:
        # « Preferred language » : une seule réponse, et le profil ne dit pas laquelle elle préfère.
        f = ask(
            "Preferred language for the interview",
            ["English", "French", "German"],
            spoken=["French", "English"],
            kind=SELECT,
        )
        self.assertIn(f["value"], ("", [], None))


class ReviewTests(unittest.TestCase):
    """Ce que la relecture a trouvé (13/10) : des cases cochées « sûres » à tort."""

    def test_a_question_that_asks_for_a_level_is_to_be_checked(self) -> None:
        # Le profil dit ses langues, pas son niveau dans chacune : « fluent in » ne peut pas
        # être tenu pour sûr — elle décoche celles qu'elle ne parle pas à ce niveau.
        for label in (
            "What languages are you fluent in?",
            "Languages you speak at a professional level",
            "Langues parlées couramment",
            "In which languages are you a native speaker?",
        ):
            f = ask(label, PALANTIR, spoken=["French", "English", "Hebrew"])
            self.assertEqual(f["value"], ["French (FRA)", "English (ENG)", "Hebrew (HEB)"], label)
            self.assertEqual((f["flag"], f["confidence"]), ("a_valider", "medium"), label)
            self.assertIn("niveau", f["advice"]["why"], label)

    def test_a_language_of_the_profile_left_out_is_said(self) -> None:
        f = ask(
            "Language Skill(s) (Check all that apply)",
            PALANTIR,
            spoken=["Chinese", "English", "Romanian"],
        )
        self.assertEqual(f["value"], ["English (ENG)"])
        self.assertEqual(f["flag"], "a_valider")
        for part in ("Chinese", "Romanian"):
            self.assertIn(part, f["advice"]["why"])

    def test_every_language_found_and_no_level_asked_is_sure(self) -> None:
        f = ask("Language Skill(s) (Check all that apply)", PALANTIR, spoken=["French", "English"])
        self.assertEqual((f["flag"], f["confidence"]), (None, "high"))
        self.assertNotIn("advice", f)


if __name__ == "__main__":
    unittest.main()
