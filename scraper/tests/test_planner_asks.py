"""« Il ne devine plus : il demande » (décision de Ben du 13/10, après le premier vrai envoi).

La règle, tenue par le planificateur de dossier (`apply/planner.py`) : une question de FAIT sur
la personne (une date, un mois, une école, un employeur, comment elle a connu l'entreprise) n'est
jamais devinée — ni par une règle, ni par un modèle. Sans le fait dans son profil, la question
est « à toi », avec sa raison. Gardé au retrait du copilote (02/12/2026) : seuls les tests qui
passent par `Planner.field_for` restent ici.

Le profil est fictif ; rien n'est codé pour une personne, une école ou un employeur.
"""

from __future__ import annotations

import copy
import unittest

from tests.test_apply_pinterest import PROFILE as BASE


def profile(**education) -> dict:
    """Le profil fictif des tests (poste à Londres et à New York : les deux pays sont dans la
    table du droit au travail)."""
    p = copy.deepcopy(BASE)
    p["education"] |= {"school_aliases": ["Ecole Polytechnique Fédérale de Lausanne"], **education}
    p["work_authorization"]["GB"] = {"authorized": "no", "sponsorship_required": "yes"}
    return p


def ask(label: str, p: dict, options: tuple[str, ...] = (), **job: str) -> dict:
    """Une question isolée, telle que le planificateur la range (liste si elle a des options)."""
    from apply.greenhouse import Question
    from apply.planner import Planner

    kind = "multi_value_single_select" if options else "input_text"
    question = Question(
        label=label, name="q", type=kind, required=True, options=list(options), description=""
    )
    return Planner(p, {}, llm=None).field_for(question, job)


class ProfileFactsAddedOnThe13thTests(unittest.TestCase):
    """Les faits que le premier vrai envoi a montrés manquants (HRT, Millennium) : ils se
    donnent une fois dans le profil ; sans eux la question est à la personne, jamais devinée."""

    YES_NO = ("Yes", "No")

    def test_how_she_heard_is_her_usual_source_not_her_linkedin_address(self) -> None:
        p = profile()
        p["links"] = {"linkedin": "https://www.linkedin.com/in/test"}
        p["application"] = {"heard_from": "LinkedIn"}
        for label in (
            "How did you hear about us?",
            "How did you hear about this role? (LinkedIn, referral, career fair…)",
            "Where did you first learn about this opportunity?",
            "Comment avez-vous connu notre entreprise ?",
        ):
            with self.subTest(label=label):
                f = ask(label, p)
                self.assertEqual(
                    (f["value"], f["source"]), ("LinkedIn", "profile:application.heard_from")
                )
        listed = ask("How did you hear about us?", p, ("Job board", "LinkedIn", "Referral"))
        self.assertEqual((listed["value"], listed["confidence"]), ("LinkedIn", "high"))
        # « Quand » n'est pas « comment ».
        when = ask("When did you first hear about us?", p, ("High School", "University"))
        self.assertEqual((when["value"], when["source"]), ("", "(aucune source)"))

    def test_a_relative_at_the_employer_is_her_answer_never_a_default(self) -> None:
        labels = (
            "Do you have any relatives currently employed by Acme?",
            "Are you related to a current Acme employee?",
            "Do you have a family member who works at Acme?",
        )
        for label in labels:
            with self.subTest(label=label):
                unknown = ask(label, profile(), self.YES_NO)
                self.assertEqual(
                    (unknown["value"], unknown["source"], unknown["kind"]),
                    ("", "profile:application.relative_at_employer", "unknown"),
                )
                p = profile()
                p["application"] = {"relative_at_employer": "no"}
                said = ask(label, p, self.YES_NO)
                self.assertEqual((said["value"], said["confidence"]), ("No", "high"))
        # Un nom de famille n'est pas une question sur ses proches.
        self.assertEqual(ask("Family name", profile())["source"], "profile:identity.last_name")

    def test_a_question_that_only_looks_like_one_of_these_is_not_answered(self) -> None:
        # Relecture du 13/10 : « related to a government official » recevait « No », « Where
        # did you learn to code? » recevait sa source d'offres.
        p = profile()
        p["application"] = {"heard_from": "LinkedIn", "relative_at_employer": "no"}
        for label in (
            "Are you related to a current or former government official?",
            "Are you, or is a relative, a government official?",
            "Do you have a relative who works for a government agency or a regulator?",
            "Do you have a family member employed by one of our clients or competitors?",
        ):
            with self.subTest(label=label):
                f = ask(label, p, self.YES_NO)
                self.assertNotEqual(f["source"], "profile:application.relative_at_employer")
                self.assertEqual(f["value"], "")
        for label in (
            "Where did you learn to code?",
            "How did you learn French?",
            "How did you find the interview process?",
            "Where did you see yourself in five years?",
        ):
            with self.subTest(label=label):
                f = ask(label, p)
                self.assertNotEqual(f["source"], "profile:application.heard_from")
                self.assertNotEqual(f["value"], "LinkedIn")
        # Les vraies, elles, sont toujours reconnues.
        for label in (
            "How did you find out about this position?",
            "How did you find this job?",
            "How did you come across this opening?",
            "Where did you see this job posting?",
        ):
            with self.subTest(label=label):
                self.assertEqual(ask(label, p)["source"], "profile:application.heard_from")

    def test_being_a_student_is_not_deduced_from_an_empty_profile(self) -> None:
        # « Are you currently a student? » : un profil sans école ne dit pas « non ».
        bare = profile()
        bare["education"] = {}
        asked = ask("Are you currently a student?", bare, self.YES_NO)
        self.assertEqual((asked["value"], asked["kind"]), ("", "unknown"))
        self.assertEqual(
            ask("Are you currently a student?", profile(), self.YES_NO)["value"], "Yes"
        )

    def test_the_end_of_her_semester_and_her_return_to_class(self) -> None:
        p = profile()
        p["availability"] |= {"semester_end": "2027-07-10", "next_semester_start": "2027-09-13"}
        for label, key, value in (
            ("When does your current semester end?", "semester_end", "2027-07-10"),
            ("What is the last day of your exams?", "semester_end", "2027-07-10"),
            ("When do you need to return to school?", "next_semester_start", "2027-09-13"),
            ("Start date of your next semester", "next_semester_start", "2027-09-13"),
        ):
            with self.subTest(label=label):
                f = ask(label, p)
                self.assertEqual((f["value"], f["source"]), (value, f"profile:availability.{key}"))
                # Une date s'écrit de dix façons : toujours à vérifier.
                self.assertEqual(f["confidence"], "medium")
                self.assertEqual(ask(label, profile())["value"], "")
        # Dans une liste de mois : l'option qui contient la date.
        listed = ask(
            "When does your current semester end?", p, ("May 2027", "June 2027", "July 2027")
        )
        self.assertEqual((listed["value"], listed["flag"]), ("July 2027", "a_valider"))
        self.assertIn("2027-07-10", listed["advice"]["why"])

    def test_her_expected_graduation_says_the_month_when_she_gave_it(self) -> None:
        asked = "What is your expected graduation date?"
        self.assertEqual(ask(asked, profile())["value"], "2028")
        dated = ask(asked, profile(graduation_month=7))
        self.assertEqual((dated["value"], dated["confidence"]), ("July 2028", "medium"))
        # Une question qui ne demande que l'année ne reçoit que l'année.
        self.assertEqual(ask("Graduation year", profile(graduation_month=7))["value"], "2028")


if __name__ == "__main__":
    unittest.main()
