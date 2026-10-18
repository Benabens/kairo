"""Points 34 et 35 du test réel (17/10, QRT) : ce que le profil ne peut pas savoir n'est jamais
rempli — et une réponse de la banque ne sert qu'à la question qu'elle traite.

34 — « Which QRT campus event did you attend? Please specify which university… » recevait le
nom de l'école (le mot « university » la rattachait à l'école). Un événement, un référent, une
recommandation : sans fait du profil, la question est à la personne, avec sa raison.

35 — « Which quantitative techniques… are you most interested in applying to financial markets,
and why? » recevait le bloc « why_company » (« interested in » suffisait), avec un chiffre du
CV de l'époque. Un bloc ne sert qu'à la question qui demande la même chose ; sinon le modèle
rédige pour la question posée, sans aucun chiffre que ni le profil ni la question ne portent ;
sans modèle, la question est à la personne.

Profil fictif ; rien n'est codé pour une personne, une école ou un employeur."""

from __future__ import annotations

import copy
import unittest

from apply import copilot, fill
from apply import retained as kept
from apply.planner import MAX_COMPOSED, WHY_COMPOSED, Planner
from tests.copilot_forms import URL, one, question, resolve
from tests.test_copilot_fill_all import Model, profile

EVENT = (
    "Which QRT campus event did you attend? Please specify which university and the name of "
    "the event. Please enter N/A if not applicable."
)


class EventAndReferralTests(unittest.TestCase):
    def test_an_event_question_is_never_answered_with_her_school(self) -> None:
        f = one(profile(), question("q_event", EVENT, type="textarea", widget="textarea"))
        self.assertEqual((f["value"], f["kind"]), ("", "unknown"))
        self.assertEqual(
            f["advice"]["why"],
            "Ton profil ne dit rien des événements de l'employeur auxquels tu as participé : "
            "réponds ici. Sinon, écris « N/A », comme le demande la question.",
        )

    def test_a_referral_is_never_supposed(self) -> None:
        for q in (
            question("q_ref", "Were you referred by a current employee?", ["Yes", "No"]),
            question("q_who", "Name of the person who referred you"),
            question("q_rec", "Who recommended you for this position?"),
        ):
            f = one(profile(), q)
            self.assertIn(f["value"], ("", []), q["label"])
            self.assertEqual(
                f["advice"]["why"],
                "Ton profil ne nomme aucune recommandation ni aucun contact chez l'employeur : "
                "réponds ici.",
                q["label"],
            )

    def test_no_model_is_asked_either(self) -> None:
        model = Model({"Were you referred": ("Yes", "Probablement.", ["No"])})
        q = question("q_ref", "Were you referred by a current employee?", ["Yes", "No"])
        f = one(profile(), q, llm=model)
        self.assertEqual((f["value"], model.asked), ("", []))

    def test_her_answer_elsewhere_is_never_reused_here(self) -> None:
        # « Yes » chez un autre employeur ne dit rien de celui-ci (revue du 17/10).
        q = question("q_ref", "Were you referred by a current employee?", ["Yes", "No"])
        elsewhere = {
            "fields": [{**q, "kind": "choice", "value": "Yes", "edited": True, "source": "ben"}]
        }
        dossier = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey={"provider": "lever", "step": {"index": 0}, "questions": [q]},
            schema=None,
            token="acme",
            job_id="42",
            url=URL,
            provider="lever",
            form_urls=[URL],
            judge=fill.Memo(None, fill.remembered([elsewhere])),
        )
        (f,) = dossier["fields"]
        self.assertEqual((f["value"], f["source"]), ("", "(aucune source)"))

    def test_a_retained_answer_to_it_is_bound_to_its_employer(self) -> None:
        for label in (EVENT, "Were you referred by a current employee?"):
            self.assertTrue(kept.employer_scoped(label, "Acme"), label)

    def test_the_idiom_in_the_event_is_not_an_event(self) -> None:
        f = one(
            profile(),
            question("q_start", "In the event of an offer, which university do you attend?"),
        )
        self.assertEqual(f["value"], "EPFL")


QUANT = (
    "Which quantitative techniques or modeling methodologies are you most interested in "
    "applying to financial markets, and why?"
)
WHY_US = "I like hard problems and small teams; 258 MB of timetables taught me a lot."
BANK = {"why_company": {"title": "why_company", "text": WHY_US, "sources": ["cv"]}}
QRT = {"title": "Quant Research Intern", "company": "QRT", "location": "Paris"}


class Writer:
    """Faux modèle qui rédige : rend `text`, garde ce qu'il a reçu."""

    def __init__(self, text: str) -> None:
        self.text, self.prompts = text, []

    def complete(self, system: str, user: str, _max: int = 0, schema=None) -> str:
        self.prompts.append(system + "\n" + user)
        return self.text


def essay(label: str, **kwargs) -> dict:
    q = question("q_text", label, type="textarea", widget="textarea")
    return one(profile(), q, bank=BANK, job=QRT, **kwargs)


class BankSenseTests(unittest.TestCase):
    def test_a_block_is_never_pasted_on_a_question_that_asks_something_else(self) -> None:
        f = essay(QUANT)
        self.assertEqual((f["value"], f["kind"]), ("", "free_text"))
        self.assertEqual(
            f["advice"]["why"],
            "Aucune réponse de ta banque ne traite cette question : écris-la ici.",
        )

    def test_the_block_answers_the_questions_that_ask_the_same_thing(self) -> None:
        for label in (
            "What makes QRT an attractive choice for your internship?",
            "Why do you want to join us?",
            "Why are you interested in working at QRT?",
            "Why QRT?",
        ):
            self.assertEqual(essay(label)["source"], "answers:why_company", label)

    def test_every_block_answers_only_its_own_question(self) -> None:
        from apply.planner import _bank_for

        cases = {
            "Tell us about a project you are proud of": "project",
            "Tell us about a project where you used video codecs": "project",
            "What are you hoping to accomplish during this internship?": None,
            "Is there anything else you would like us to know?": "anything_else",
            "Additional information": "anything_else",
            "Extra": "anything_else",
            "Describe your extracurricular activities": None,
            "When can you start?": "availability",
            "Please describe your availability": "availability",
            "Have you ever worked at a startup?": None,
        }
        for label, ident in cases.items():
            self.assertEqual(_bank_for(label, "Acme"), ident, label)

    def test_a_long_employer_name_is_still_the_employer(self) -> None:
        from apply.planner import _bank_for

        for label, company in (
            ("Why do you want to join Point72?", "Point72 Asset Management"),
            ("Why Goldman Sachs?", "The Goldman Sachs Group, Inc."),
            ("Why do you want to work at Jane Street?", "Jane Street Capital"),
        ):
            self.assertEqual(_bank_for(label, company), "why_company", label)

    def test_a_preference_is_a_fact_never_written_by_a_model(self) -> None:
        writer = Writer("Paris, because I speak French and want to stay close to my family.")
        f = essay("Which of our offices would you prefer, and why?", llm=writer)
        self.assertEqual((f["value"], writer.prompts), ("", []))

    def test_with_a_model_it_writes_for_the_question_asked_without_a_new_figure(self) -> None:
        writer = Writer(
            "Stochastic calculus and time-series models, which I met in Probability & "
            "Statistics and want to test on real market data."
        )
        f = essay(QUANT, llm=writer)
        self.assertEqual(f["value"], writer.text)
        self.assertEqual((f["kind"], f["flag"]), ("free_text", "a_valider"))
        self.assertEqual(
            f["advice"]["why"],
            "Rédigé pour cette question à partir de ta banque de réponses et de ton profil : "
            "relis-le.",
        )
        self.assertIn(QUANT, writer.prompts[0])

    def test_a_written_answer_with_a_year_or_a_grade_is_thrown_away_too(self) -> None:
        for text in (
            "I have loved probability since 2019, and want to apply it to markets.",
            "My GPA of 4.61 shows I can handle stochastic calculus and time series.",
        ):
            p = profile(gpa="4.61 / 6")
            q = question("q_text", QUANT, type="textarea", widget="textarea")
            f = one(p, q, bank=BANK, job=QRT, llm=Writer(text))
            self.assertEqual(f["value"], "", text)

    def test_a_question_of_fact_is_never_written_by_a_model(self) -> None:
        writer = Writer("No, I have never applied to this firm before and have no conflict.")
        for label in (
            "Have you applied to QRT before?",
            "Please describe any potential conflict of interest.",
            "What is your notice period?",
            "Do you have relatives working at QRT?",
        ):
            f = essay(label, llm=writer)
            self.assertEqual(f["value"], "", label)
        self.assertEqual(writer.prompts, [])

    def test_nothing_sensitive_and_no_grade_reaches_the_model(self) -> None:
        p = profile(gpa="4.61 / 6", coursework=["Algorithms (5.5/6)", "Analysis: 5.25"])
        p["eeo"] = {"gender": "Prefer to self-describe as Zorblax"}
        writer = Writer(
            "Stochastic calculus and time-series models, which I met in my coursework and "
            "want to test on real market data."
        )
        q = question("q_text", QUANT, type="textarea", widget="textarea")
        one(p, q, bank=BANK, job=QRT, llm=writer)
        (prompt,) = writer.prompts
        for secret in ("4.61", "5.5", "5.25", "Zorblax", "sponsorship", "Lausanne"):
            self.assertNotIn(secret, prompt.split("MATÉRIAU", 1)[1], secret)
        self.assertIn("Algorithms", prompt)

    def test_an_acronym_is_read_with_its_case(self) -> None:
        # « Imperial Technologies » → « IT » ne fait pas de « about it? » une question sur lui.
        q = question("q_text", "What excites you about it?", type="textarea", widget="textarea")
        job = {**QRT, "company": "Imperial Technologies"}
        self.assertNotEqual(one(profile(), q, bank=BANK, job=job)["source"], "answers:why_company")

    def test_a_written_answer_kept_across_surveys_keeps_what_it_says_of_itself(self) -> None:
        # Un nouveau relevé (sans modèle à la seconde passe) reprend le texte : il reste « à
        # vérifier », rédigé — jamais « écris-la ici » sur un texte déjà là.
        q = question("q_text", QUANT, type="textarea", widget="textarea")
        text = "Stochastic calculus and time-series models, met in my coursework, tested on data."
        first = resolve(profile(), [q], bank=BANK, job=QRT, llm=Writer(text))
        previous = {"fields": [copy.deepcopy(f) for f in first.values()]}
        again = resolve(profile(), [q], bank=BANK, job=QRT, previous=previous)["q_text"]
        self.assertEqual(
            (again["value"], again["source"], again["flag"], again["advice"]["why"]),
            (text, "answers:(rédigé)", "a_valider", WHY_COMPOSED),
        )

    def test_the_model_writes_a_bounded_number_of_texts_per_form(self) -> None:
        # Un formulaire à vingt zones de texte sans bloc ne coûte pas vingt appels.
        writer = Writer("Stochastic calculus and time-series models, tested on real market data.")
        qs = [
            question(
                f"q{i}", f"Which modeling methods interest you most, part {i}?", type="textarea"
            )
            for i in range(20)
        ]
        fields = resolve(profile(), qs, bank=BANK, job=QRT, llm=writer)
        self.assertEqual(len(writer.prompts), MAX_COMPOSED)
        self.assertEqual(sum(bool(f["value"]) for f in fields.values()), MAX_COMPOSED)

    def test_a_written_answer_with_a_figure_from_nowhere_is_thrown_away(self) -> None:
        # « 258 » est dans la banque, pas dans le profil ni dans la question : jamais repris.
        f = essay(QUANT, llm=Writer("I processed 258 MB of timetables with Kalman filters."))
        self.assertEqual(f["value"], "")


if __name__ == "__main__":
    unittest.main()
