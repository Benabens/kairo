"""Point 40 du test réel (17/10, Perplexity) : un EXERCICE demandé par l'employeur (« create a
Perplexity thread… paste the shared URL ») n'était pas expliqué — le champ restait « lien à
coller », sans dire qu'il y avait quelque chose à FAIRE d'abord. Il est présenté comme une tâche,
avec la durée que la page annonce ; il n'est jamais rempli (ni lien du profil, ni texte).

Libellé et en-tête de section tels que l'extension les relève sur le vrai formulaire Ashby de
Perplexity (banc `perplexity-mts-ml-search-agents`). Profil fictif."""

from __future__ import annotations

import unittest

from apply import expects
from tests.copilot_forms import one, question
from tests.test_copilot_fill_all import profile

LABEL = "Exercise Submission (Shared URL)"
SECTION = (
    "Perplexity Exercise — Before the interview process, we ask candidates to familiarize "
    "themselves with Perplexity's products. Please choose either Option 1 or Option 2 below. We "
    "expect this exercise to take 2 minutes or less, although you're welcome to spend longer."
)


class ExerciseTests(unittest.TestCase):
    def test_an_exercise_is_a_task_with_the_time_the_page_gives(self) -> None:
        f = one(profile(), question("ex", LABEL, group=SECTION), provider="ashby")
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertEqual(f["task"], {"minutes": 2})
        self.assertEqual(
            f["advice"]["why"],
            "Exercice demandé par l'employeur (« Perplexity Exercise ») : à faire toi-même, "
            "environ 2 min d'après la page. Fais-le, puis colle ici son lien.",
        )

    def test_without_a_time_on_the_page_none_is_made_up(self) -> None:
        f = one(profile(), question("ex", "Coding challenge submission (link to your repo)"))
        self.assertEqual(f["task"], {"minutes": None})
        self.assertIn("la page ne dit pas combien de temps", f["advice"]["why"])

    def test_durations_are_read_as_the_page_writes_them(self) -> None:
        for text, minutes in (
            ("We expect this exercise to take 2 minutes or less", 2),
            ("This take-home should take about 30-45 minutes", 45),
            ("Plan for approximately 2 hours", 120),
            ("Complete the assignment within 1.5 hours", 90),
        ):
            self.assertEqual(expects.minutes(text), minutes, text)

    def test_a_question_that_only_talks_about_a_challenge_is_ordinary(self) -> None:
        for label in (
            "Tell us about a challenge you overcame",
            "What was the hardest assignment in your degree?",
        ):
            self.assertIsNone(expects.exercise(label, "", None), label)


if __name__ == "__main__":
    unittest.main()
