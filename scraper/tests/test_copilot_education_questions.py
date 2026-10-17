"""Point 33 du test réel (17/10) : les études posées HORS du bloc « Education » de Greenhouse —
des questions de l'employeur, en listes à lui (« Current School Name », 2 512 écoles ; « Current
Academic Degree »). Le profil avait tout ; le panneau disait « Pas de réponse dans ton profil ».

Mêmes règles que le bloc : l'école par son nom ou un de ses autres noms DÉCLARÉS, jamais une
voisine ; le diplôme par son niveau, jamais un niveau au-dessus. Sinon la question est à la
personne, avec sa raison. Profil fictif ; rien n'est codé pour une personne ou une école."""

from __future__ import annotations

import unittest

from tests.copilot_forms import one, question
from tests.test_copilot_fill_all import profile

SCHOOLS = [
    "Other",
    "École Polytechnique",
    "École Polytechnique Fédérale de Lausanne (EPFL)",
    "ETH Zurich",
    "University of Lausanne",
]


class SchoolListTests(unittest.TestCase):
    def test_her_school_is_found_in_the_employer_list_by_its_declared_names(self) -> None:
        # « École Polytechnique Fédérale de Lausanne (EPFL) » : son nom ET son sigle, deux noms
        # qu'elle a déclarés — l'option est la sienne.
        f = one(profile(), question("q_school", "Current School Name", SCHOOLS))
        self.assertEqual(
            (f["value"], f["source"], f["confidence"]),
            ("École Polytechnique Fédérale de Lausanne (EPFL)", "profile:education.school", "high"),
        )

    def test_a_neighbour_school_is_never_chosen_the_person_reads_why(self) -> None:
        # Ni « École Polytechnique » ni « University of Lausanne » : ce sont d'autres écoles.
        neighbours = [s for s in SCHOOLS if "EPFL" not in s]
        f = one(profile(), question("q_school", "Current School Name", neighbours))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertIn(
            "« EPFL » (ton profil) n'est pas une option de cette liste", f["advice"]["why"]
        )

    def test_a_yes_no_question_about_a_school_is_not_a_list_of_schools(self) -> None:
        f = one(
            profile(), question("q_partner", "Is your university a partner school?", ["Yes", "No"])
        )
        self.assertNotEqual(f["value"], "EPFL")


DEGREES = ["Bachelor's Degree", "Master's Degree", "Engineering Degree", "PhD", "Postdoc"]


class DegreeListTests(unittest.TestCase):
    def test_her_current_degree_is_its_level_in_the_words_of_the_list(self) -> None:
        for label in ("Current Academic Degree", "Degree", "Degree type", "Academic degree"):
            f = one(profile(), question("q_degree", label, DEGREES))
            self.assertEqual(
                (f["value"], f["source"]), ("Bachelor's Degree", "profile:education.degree"), label
            )

    def test_her_highest_degree_obtained_is_not_the_one_she_is_pursuing(self) -> None:
        # Une étudiante en Bachelor n'a peut-être encore aucun diplôme du supérieur.
        f = one(profile(), question("q_highest", "Highest degree obtained", DEGREES))
        self.assertNotEqual(f["value"], "Bachelor's Degree")


if __name__ == "__main__":
    unittest.main()
