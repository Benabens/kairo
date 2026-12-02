"""Remplissage des dossiers — la préférence de rôle (série du 13/10, point 22).

Constat : « only apply to one internship » — le copilote a choisi « Development » seul alors
que la personne préfère la quant. Elle écrit une fois, dans son profil, les mots qui désignent
les postes qu'elle préfère, dans l'ordre (`role_preference`). Un formulaire qui n'admet qu'un
choix reçoit le premier qui y correspond ; un formulaire qui en admet plusieurs, tout ce qui y
correspond. Toujours « à vérifier » : rapprocher un mot d'une option est une lecture.

Rien n'est codé pour une personne ni pour un employeur : les mots viennent du profil.
"""

from __future__ import annotations

import copy
import unittest

from apply import cloud, roles
from apply import profile as prof
from apply.planner import Planner, Question
from tests.test_apply_pinterest import PROFILE

SINGLE, MULTI = "multi_value_single_select", "multi_value_multi_select"
PROGRAMS = ["Quantitative Trading", "Quantitative Strategy", "Development", "Operations"]
ONLY_ONE = "Which internship program are you applying to? Please only apply to one internship."
JOB = {"title": "2027 Internship", "company": "Acme Trading", "location": "Dublin, Ireland"}


def ask(
    label: str, options: list[str], *, prefs, kind: str = SINGLE, required: bool = True
) -> dict:
    profile = copy.deepcopy(PROFILE)
    profile["role_preference"] = prefs
    q = Question(label=label, name="q", type=kind, required=required, options=list(options))
    return Planner(profile, {}, llm=None).field_for(q, JOB)


class RolesTests(unittest.TestCase):
    def test_a_word_of_the_profile_designates_the_options_that_say_it(self) -> None:
        self.assertTrue(roles.says("Quantitative Trading", "quant"))
        self.assertTrue(roles.says("Software Engineering (Backend)", "software engineering"))
        self.assertTrue(roles.says("Recherche quantitative", "quant"))
        self.assertFalse(roles.says("Development", "quant"))
        # Un mot entier ou son début, jamais un morceau au milieu d'un autre mot.
        self.assertFalse(roles.says("Subsequent rounds", "quant"))
        self.assertFalse(roles.says("Design", "sign"))
        # Trop court pour désigner quoi que ce soit.
        self.assertFalse(roles.says("Quantitative Trading", "q"))

    def test_one_choice_is_the_first_preference_the_list_can_say(self) -> None:
        self.assertEqual(roles.pick_one(PROGRAMS, ["development", "quant"]), ("Development", []))
        # Le premier mot ne désigne rien ici : le suivant décide.
        self.assertEqual(
            roles.pick_one(PROGRAMS, ["machine learning", "development"]), ("Development", [])
        )

    def test_a_word_that_designates_several_options_is_refined_by_the_next_ones(self) -> None:
        self.assertEqual(
            roles.pick_one(PROGRAMS, ["quant", "trading", "development"]),
            ("Quantitative Trading", []),
        )
        # Rien ne départage : pas de pari, les candidates sont rendues.
        self.assertEqual(
            roles.pick_one(PROGRAMS, ["quant", "development"]),
            (None, ["Quantitative Trading", "Quantitative Strategy"]),
        )

    def test_nothing_in_the_list_or_nothing_in_the_profile(self) -> None:
        self.assertEqual(roles.pick_one(PROGRAMS, ["design"]), (None, []))
        self.assertEqual(roles.pick_one(PROGRAMS, []), (None, []))
        self.assertEqual(roles.pick_all(PROGRAMS, ["design"]), [])

    def test_several_choices_are_everything_that_matches_in_order_of_preference(self) -> None:
        self.assertEqual(
            roles.pick_all(PROGRAMS, ["quant", "development"]),
            ["Quantitative Trading", "Quantitative Strategy", "Development"],
        )
        self.assertEqual(roles.pick_all(PROGRAMS, ["development", "quant"])[0], "Development")

    def test_the_preferences_of_a_profile_are_cleaned(self) -> None:
        self.assertEqual(
            roles.preferences(["  Quant ", "", None, "quant", "Software"]), ["Quant", "Software"]
        )
        self.assertEqual(roles.preferences("quant"), ["quant"])
        self.assertEqual(roles.preferences(None), [])


class PlannerTests(unittest.TestCase):
    def test_only_one_choice_and_she_prefers_quant(self) -> None:
        f = ask(ONLY_ONE, PROGRAMS, prefs=["quant", "trading", "development"])
        self.assertEqual(
            (f["kind"], f["value"], f["source"]),
            ("choice", "Quantitative Trading", "profile:role_preference"),
        )
        # Une lecture de sa préférence : à vérifier, avec sa raison.
        self.assertEqual((f["flag"], f["confidence"]), ("a_valider", "medium"))
        self.assertIn("quant", f["advice"]["why"])

    def test_two_options_say_her_first_preference_she_chooses_between_them(self) -> None:
        f = ask(ONLY_ONE, PROGRAMS, prefs=["quant", "development"])
        self.assertEqual((f["kind"], f["value"], f["flag"]), ("unknown", "", "a_remplir"))
        self.assertEqual(
            [c["value"] for c in f["advice"]["choices"]],
            ["Quantitative Trading", "Quantitative Strategy"],
        )

    def test_several_choices_allowed_everything_that_matches(self) -> None:
        label = "Which programs are you interested in? (select all that apply)"
        f = ask(label, PROGRAMS, prefs=["quant", "development"], kind=MULTI)
        self.assertEqual(
            f["value"], ["Quantitative Trading", "Quantitative Strategy", "Development"]
        )
        self.assertEqual((f["kind"], f["flag"]), ("choice", "a_valider"))

    def test_boxes_that_admit_only_one_answer_are_treated_as_one_choice(self) -> None:
        f = ask(ONLY_ONE, PROGRAMS, prefs=["development", "quant"], kind=MULTI)
        self.assertEqual(f["value"], ["Development"])

    def test_other_ways_to_ask(self) -> None:
        for label in (
            "Which team are you most interested in?",
            "Preferred role",
            "Area of interest",
            "What position are you applying for?",
            "Track preference",
            "Quel programme t'intéresse ?",
        ):
            f = ask(label, PROGRAMS, prefs=["development"])
            self.assertEqual(
                (f["value"], f["source"]), ("Development", "profile:role_preference"), label
            )

    def test_without_a_preference_or_without_a_match_the_question_follows_its_usual_path(
        self,
    ) -> None:
        for prefs in ([], ["design"]):
            f = ask(ONLY_ONE, PROGRAMS, prefs=prefs)
            self.assertNotEqual(f.get("source"), "profile:role_preference", prefs)
            self.assertIn(f["value"], ("", None))

    def test_a_question_that_is_not_about_a_role_is_never_answered_from_it(self) -> None:
        # Les mêmes mots dans une liste qui demande autre chose.
        for label in (
            "How did you hear about us?",
            "Which office do you prefer?",
            "Highest degree",
        ):
            f = ask(label, [*PROGRAMS, "Research"], prefs=["research", "quant"])
            self.assertNotEqual(f.get("source"), "profile:role_preference", label)


class ReviewTests(unittest.TestCase):
    """Ce que la relecture a trouvé (13/10) : chaque cas, rouge d'abord."""

    def test_one_or_more_is_not_only_one(self) -> None:
        label = "Which programs are you applying to? Select one or more."
        f = ask(label, PROGRAMS, prefs=["quant", "development"], kind=MULTI)
        self.assertEqual(
            f["value"], ["Quantitative Trading", "Quantitative Strategy", "Development"]
        )
        for several in (
            "Choose one or several teams you would like to join",
            "Pick at least one track of interest",
        ):
            g = ask(several, PROGRAMS, prefs=["quant", "development"], kind=MULTI)
            self.assertEqual(len(g["value"]), 3, several)

    def test_a_question_of_fact_is_never_answered_from_a_preference(self) -> None:
        # Ses études, son poste actuel : des faits — pas ce qu'elle préfère.
        study = ["Quantitative Finance", "Computer Science", "Software Development"]
        for label in (
            "What is your area of study?",
            "What is your current role?",
            "Which department are you currently in?",
            "What was your previous position?",
            "Which program are you enrolled in?",
            "What is your field of study?",
        ):
            f = ask(label, study, prefs=["quant", "software"])
            self.assertNotEqual(f.get("source"), "profile:role_preference", label)

    def test_a_preference_of_several_words_designates_the_option_that_says_them_all(self) -> None:
        options = ["Quantitative Research", "Quantitative Trading", "Development"]
        self.assertTrue(roles.says("Quantitative Research", "quant research"))
        self.assertFalse(roles.says("Quantitative Trading", "quant research"))
        self.assertEqual(
            roles.pick_one(options, ["quant research", "development"]),
            ("Quantitative Research", []),
        )
        # L'ordre des mots de la liste n'est pas celui de la personne.
        self.assertTrue(roles.says("Research, Quantitative", "quant research"))

    def test_a_preference_written_as_one_line_is_read(self) -> None:
        # « quant > software » : l'ordre est dit par le signe, la virgule ou le point-virgule.
        self.assertEqual(roles.preferences("quant > software"), ["quant", "software"])
        self.assertEqual(
            roles.preferences("quant, trading ; software"), ["quant", "trading", "software"]
        )
        self.assertEqual(roles.preferences({"order": ["quant", "software"]}), ["quant", "software"])
        self.assertEqual(roles.preferences({"order": "quant > software"}), ["quant", "software"])
        for nothing in (None, "", 3, {"other": 1}):
            self.assertEqual(roles.preferences(nothing), [], nothing)


class CloudProfileTests(unittest.TestCase):
    def test_the_preference_of_an_account_in_the_base_reaches_the_planner(self) -> None:
        # Pour tous les comptes : la préférence saisie dans Réglages arrive au planificateur.
        row = {
            "data": {"identity": {"first_name": "Alice"}, "role_preference": ["quant", "trading"]}
        }
        profile, _, _ = cloud.profile_from_rows(row, None, user_id="user-1", key=None)
        self.assertEqual(profile["role_preference"], ["quant", "trading"])
        q = Question(label=ONLY_ONE, name="q", type=SINGLE, required=True, options=list(PROGRAMS))
        f = Planner(profile, {}, llm=None).field_for(q, JOB)
        self.assertEqual(f["value"], "Quantitative Trading")

    def test_the_local_profile_may_carry_it(self) -> None:
        # Le fichier local du propriétaire : la clé est dans le modèle, donc admise.
        local = copy.deepcopy(prof.load_profile(prof.EXAMPLE_PATH))
        local["role_preference"] = ["quant"]
        self.assertEqual(prof.closed_profile(local)["role_preference"], ["quant"])


if __name__ == "__main__":
    unittest.main()
