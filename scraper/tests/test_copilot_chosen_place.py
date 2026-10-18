"""Point 37 du test réel (17/10, Point72) : sur une offre à plusieurs lieux (New York, London,
Paris), « Will you now or in the future require sponsorship…? » restait « Pas de réponse ». Le
poste est dans trois pays et le profil ne dit pas la même chose pour tous ; mais le formulaire
demande OÙ elle veut travailler. Une fois ce lieu choisi par elle, c'est son pays qui répond
(Paris → pas de visa pour qui travaille dans l'Union sans visa).

Le lieu préféré est un fait sur elle : jamais choisi à sa place. Plusieurs lieux choisis qui
n'appellent pas la même réponse : la question reste à elle, avec la raison. Profil fictif."""

from __future__ import annotations

import copy
import unittest

from tests.copilot_forms import question, resolve
from tests.test_copilot_fill_all import profile

JOB = {
    "title": "Quantitative Software Developer Intern",
    "company": "Acme",
    "location": "New York, NY, United States; London, United Kingdom; Paris, France",
}
PLACE = question(
    "q_place[]",
    "What is your preferred work location?",
    ["New York", "London", "Paris"],
    type="multi_value_multi_select",
    widget="checkbox_group",
)
VISA = question(
    "q_visa",
    "Will you now or in the future require sponsorship for employment visa status?",
    ["Yes", "No"],
)
US_ONLY = question(
    "q_us", "Are you legally authorized to work in the United States?", ["Yes", "No"]
)


def fields(previous: dict | None = None) -> dict[str, dict]:
    return resolve(profile(), [PLACE, VISA, US_ONLY], job=JOB, previous=previous)


def dossier_with(places: list[str]) -> dict:
    """Le dossier après qu'elle a coché ces lieux dans la page (sa correction)."""
    first = fields()
    out = {"fields": [copy.deepcopy(f) for f in first.values()]}
    for f in out["fields"]:
        if f["key"] == "q_place[]":
            f.update(value=places, edited=True, kind="choice")
    return out


class ChosenPlaceTests(unittest.TestCase):
    def test_before_she_chooses_the_place_is_hers_and_the_visa_question_too(self) -> None:
        f = fields()
        self.assertIn(f["q_place[]"]["value"], ("", []))
        self.assertEqual(f["q_visa"]["value"], "")

    def test_before_she_chooses_she_reads_that_the_answer_waits_for_the_place(self) -> None:
        self.assertEqual(
            fields()["q_visa"]["advice"]["why"],
            "La réponse dépend du lieu que tu choisis dans ce formulaire (« What is your "
            "preferred work location? ») : choisis-le d'abord.",
        )

    def test_the_place_question_says_that_its_answer_decides_others(self) -> None:
        # L'extension relit alors le formulaire dès qu'elle y répond (sinon rien ne repasse).
        self.assertTrue(fields()["q_place[]"].get("decides"))
        alone = resolve(profile(), [PLACE], job=JOB)
        self.assertFalse(alone["q_place[]"].get("decides"))

    def test_the_place_she_chose_answers_the_visa_question(self) -> None:
        visa = fields(dossier_with(["Paris"]))["q_visa"]
        self.assertEqual((visa["value"], visa["confidence"]), ("No", "medium"))
        self.assertEqual(
            visa["advice"]["why"],
            "D'après le lieu que tu as choisi dans ce formulaire (Paris) : vérifie.",
        )

    def test_places_that_do_not_agree_leave_it_to_her(self) -> None:
        visa = fields(dossier_with(["Paris", "London"]))["q_visa"]
        self.assertEqual(visa["value"], "")
        self.assertEqual(
            visa["advice"]["why"],
            "Les lieux que tu as choisis (Paris, London) n'appellent pas la même réponse : "
            "réponds pour celui que tu vises.",
        )

    def test_a_deduced_answer_that_no_longer_holds_is_withdrawn_from_the_page(self) -> None:
        # Paris coché : « No » écrit dans la page. Elle coche aussi London : le dossier se vide, et
        # le champ dit au script de page de retirer ce qu'il y avait écrit (`withdrawn`).
        first = fields(dossier_with(["Paris"]))
        previous = {"fields": [copy.deepcopy(f) for f in first.values()]}
        for f in previous["fields"]:
            if f["key"] == "q_place[]":
                f.update(value=["Paris", "London"], edited=True)
        visa = fields(previous)["q_visa"]
        self.assertEqual((visa["value"], visa.get("withdrawn")), ("", True))
        self.assertFalse(first["q_visa"].get("withdrawn"))

    def test_only_a_list_of_places_where_she_would_work_counts(self) -> None:
        live = question("q_live", "Which city do you currently live in?", ["Paris", "London"])
        remote = question(
            "q_remote", "Do you prefer to work in an office or remotely?", ["Office", "Remote"]
        )
        plural = question(
            "q_pref",
            "Location preferences",
            ["New York", "London", "Paris"],
            type="multi_value_multi_select",
            widget="checkbox_group",
        )
        for q, counts in ((live, False), (remote, False), (plural, True)):
            first = resolve(profile(), [q, VISA], job=JOB)
            self.assertEqual(bool(first[q["key"]].get("decides")), counts, q["label"])
        # Une question bureau / télétravail cochée ne bloque pas la vraie question du lieu.
        previous = {
            "fields": [
                copy.deepcopy(f)
                for f in resolve(profile(), [remote, PLACE, VISA], job=JOB).values()
            ]
        }
        for f in previous["fields"]:
            if f["key"] == "q_remote":
                f.update(value="Office", edited=True)
            if f["key"] == "q_place[]":
                f.update(value=["Paris"], edited=True)
        self.assertEqual(
            resolve(profile(), [remote, PLACE, VISA], job=JOB, previous=previous)["q_visa"][
                "value"
            ],
            "No",
        )

    def test_a_question_that_names_its_country_keeps_it(self) -> None:
        before = fields()["q_us"]["value"]
        self.assertEqual(fields(dossier_with(["Paris"]))["q_us"]["value"], before)


if __name__ == "__main__":
    unittest.main()
