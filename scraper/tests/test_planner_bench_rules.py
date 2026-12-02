"""Règles du planificateur corrigées ou écrites d'après le banc des 30 vrais formulaires
(docs/archive/copilote/COPILOT-BENCH.md, 09/10). Les libellés sont ceux des formulaires ; le
profil est fictif. Une valeur fausse dans un champ « sûr » est plus grave qu'un champ vide : la
personne ne la relira pas."""

from __future__ import annotations

import copy
import unittest

from apply.greenhouse import Question
from apply.planner import Planner
from tests.test_apply_pinterest import PROFILE as BASE

JOB = {"location": "London, United Kingdom", "company": "Acme", "title": "Intern"}


def profile(**education) -> dict:
    p = copy.deepcopy(BASE)
    p["education"] |= education
    return p


def ask(
    label: str, kind: str = "input_text", options=(), *, required=False, p=None, job=JOB, name="q"
):
    q = Question(label=label, name=name, type=kind, required=required, options=list(options))
    return Planner(p or profile(), {}, llm=None).field_for(q, job)


SELECT, MULTI, FILE = "multi_value_single_select", "multi_value_multi_select", "input_file"


class FalseSureTests(unittest.TestCase):
    """Trois valeurs fausses écrites « sûres » sur le banc ; les précisions remplies d'office."""

    def test_a_discipline_of_a_degree_the_profile_does_not_prepare_is_not_answered(self) -> None:
        disciplines = ["Computer Science", "Communication Systems", "Mathematics"]
        f = ask("Please confirm your postgraduate discipline(s)", MULTI, disciplines)
        self.assertIn(f["value"], ("", [], None))
        self.assertEqual(f["kind"], "unknown")
        self.assertIn("ne prépares pas", f["advice"]["why"])
        rating = ask("What is your postgraduate academic performance rating?", SELECT, ["Top 5%"])
        self.assertIn(rating["value"], ("", None))
        # La discipline du diplôme qu'elle prépare, elle, reste répondue.
        mine = ask("Please confirm your undergraduate discipline(s)", MULTI, disciplines)
        self.assertIn(mine["value"], ("Communication Systems", ["Communication Systems"]))
        self.assertEqual(ask("Major", SELECT, disciplines)["value"], "Communication Systems")
        # Et un profil de master répond à la question « postgraduate ».
        master = profile(degree="MSc in Communication Systems")
        again = ask("Please confirm your postgraduate discipline(s)", MULTI, disciplines, p=master)
        self.assertIn(again["value"], ("Communication Systems", ["Communication Systems"]))

    def test_a_file_field_never_receives_a_text(self) -> None:
        label = (
            "Please upload your academic record document (e.g. University Transcript, "
            "Transcript of Records, Marksheet, or Statement of Marks)."
        )
        f = ask(label, FILE, required=True)
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        self.assertIn("relevé de notes", f["advice"]["why"])
        # Quel que soit le mot du libellé qui ressemble à un fait du profil.
        for other in (
            "School certificate",
            "Portfolio from your university",
            "LinkedIn export",
            "Upload your GitHub contributions",
        ):
            g = ask(other, FILE)
            self.assertEqual((g["kind"], g["value"]), ("unknown", ""), other)

    def test_a_conditional_follow_up_is_not_filled_by_default(self) -> None:
        for label in (
            "If latest field of study is not listed, please specify.",
            "We are always aiming to keep our school list inclusive of all institutions. If you do "
            'not see your University listed in the previous question, please choose "other" and '
            "let us know your school name here.",
            "If other, please specify your major",
            "If you selected other, which university do you attend?",
            "Si autre, précisez votre école",
        ):
            f = ask(label)
            self.assertEqual((f["kind"], f["value"]), ("unknown", ""), label)
            self.assertIn("d'avant", f["advice"]["why"], label)
        # Une question qui n'est pas une précision reste répondue.
        self.assertEqual(ask("Which university do you attend?")["value"], "EPFL")
        self.assertEqual(ask("Field of study")["value"], "Communication Systems")


YES_NO = ["Yes", "No"]


class WorkAuthorizationRulesTests(unittest.TestCase):
    """Le droit au travail se tire du profil, par pays — jamais d'un modèle. Le banc laissait 20
    de ces champs vides alors que le profil portait la réponse : libellés non reconnus, options
    en phrases, lieu du poste illisible. (Profil fictif : UE oui, US / CA / GB sponsoring.)"""

    def p(self) -> dict:
        p = profile()
        p["work_authorization"]["GB"] = {"authorized": "no", "sponsorship_required": "yes"}
        return p

    def test_options_written_as_sentences(self) -> None:
        # Stripe : la question nomme le pays, les options sont des phrases.
        eligible = ask(
            "Are you currently eligible to work in the United States?",
            SELECT,
            [
                "Yes, I am currently eligible to work in the United States",
                "No, I am not currently eligible to work in the United States",
            ],
            required=True,
            p=self.p(),
            job={"location": "New York, Seattle, South San Francisco HQ"},
        )
        self.assertEqual(
            (eligible["kind"], eligible["value"]),
            ("sensitive", "No, I am not currently eligible to work in the United States"),
        )
        sponsor = ask(
            "Do you require visa sponsorship, now or in the future, to continue working in Canada?",
            SELECT,
            [
                "Yes, I will require visa sponsorship now or in the future",
                "No, I do not require visa sponsorship now or in the future",
            ],
            p=self.p(),
            job={"location": "Toronto"},
        )
        self.assertEqual(
            sponsor["value"], "Yes, I will require visa sponsorship now or in the future"
        )
        # Deux options commencent par « Yes » (Datadog) : pas de pari.
        three = ask(
            "Are you legally authorised to work full-time in the country where this job is based?",
            SELECT,
            [
                "Yes, no restriction.",
                "Yes, but I will need sponsorship in the future",
                "No, I need sponsorship now.",
            ],
            p=self.p(),
            job={"location": "Paris, France"},
        )
        self.assertEqual((three["kind"], three["value"]), ("sensitive", ""))

    def test_the_question_asked_is_the_first_thing_the_label_names(self) -> None:
        # Optiver Londres : « you must have the right to work in the UK… (no sponsorship) » —
        # une question de DROIT au travail, pas de sponsoring : « Yes » aurait été faux.
        label = (
            "To be eligible for this role, you must have the right to work in the UK for the full "
            "duration of the London Summer 2027 internship. Optiver does not offer visa "
            "sponsorship."
        )
        options = [
            "Yes, I confirm that I meet this requirement.",
            "No, I do not meet this requirement.",
        ]
        f = ask(
            label,
            SELECT,
            options,
            required=True,
            p=self.p(),
            job={"location": "London, United Kingdom"},
        )
        self.assertEqual(f["value"], "No, I do not meet this requirement.")
        # Et l'inverse : le sponsoring d'abord, l'autorisation ensuite (Jump Trading).
        g = ask(
            "Will you require sponsorship for work authorization in the future?",
            SELECT,
            YES_NO,
            p=self.p(),
            job={"location": "London, United Kingdom"},
        )
        self.assertEqual(g["value"], "Yes")

    def test_permission_to_work_in_a_named_country(self) -> None:
        f = ask(
            "Do you have permission to work in Portugal? (eg. European Union citizen)",
            SELECT,
            YES_NO,
            p=self.p(),
            job={"location": "In-Office"},
        )
        self.assertEqual((f["kind"], f["value"]), ("sensitive", "Yes"))

    def test_where_the_job_is(self) -> None:
        from apply.planner import job_countries, job_country

        readable = {
            "Zurich, CH": ["CH"],
            "Toronto, ON, CA": ["CA"],
            "San Francisco, CA, US; Remote, US": ["US"],
            "New York, NY": ["US"],
            "Seattle, WA • New York, NY": ["US"],
            "London, United Kingdom | Amsterdam, Netherlands": ["GB", "NL"],
            # Une annonce écrit tous ses lieux de la même façon : « New York, NY » dit que
            # « San Francisco, CA », à côté, est la Californie (Figma).
            "San Francisco, CA • New York, NY": ["US"],
        }
        for location, expected in readable.items():
            self.assertEqual(job_countries({"location": location}), expected, location)
        # « San Francisco, CA » : la Californie, pas le Canada — et « Berlin, DE » ? Le code seul
        # ne le dit pas : jamais deviné (avant : « CA » en fin de lieu valait le Canada).
        for location in (
            "San Francisco, CA",
            "Berlin, DE",
            "In-Office",
            "London",
            "Chicago; New York",
            "",
        ):
            self.assertEqual(job_countries({"location": location}), [], location)
            self.assertIsNone(job_country({"location": location}), location)


class GraduationRulesTests(unittest.TestCase):
    """L'année (et le mois) de fin d'études sont dans le profil : la bonne option d'une liste
    maison se calcule, sans modèle. Profil : fin en 2028 ; mois inconnu, puis juin."""

    def pick(self, label: str, options: list[str], **education) -> dict:
        return ask(label, SELECT, options, required=True, p=profile(**education))

    def test_a_list_of_years_is_a_fact(self) -> None:
        years = ["2024", "2025", "2026", "2027", "2028", "2029", "2030"]
        for label in (
            "What year will you graduate?",
            "When will you be graduating?",
            "When is your expected year of graduation?",
        ):
            f = self.pick(label, years)
            self.assertEqual(
                (f["value"], f["source"], f["confidence"]),
                ("2028", "profile:education.graduation_year", "high"),
                label,
            )

    def test_months_seasons_and_ranges_need_the_month(self) -> None:
        june = {"graduation_month": 6}
        cases = [
            (
                "When is your graduation date (actual or expected)?",
                [
                    "Spring 2027",
                    "Summer 2027",
                    "Fall 2027",
                    "Spring 2028",
                    "Summer 2028",
                    "Fall 2028",
                    "Other",
                ],
                "Spring 2028",
            ),
            (
                "What is your expected graduation date?",
                ["Fall 2027", "Winter 2028", "Spring/Summer 2028", "Fall 2028", "Winter 2029"],
                "Spring/Summer 2028",
            ),
            (
                "When is your anticipated graduation date - please select a Graduation Date range:",
                [
                    "I've already graduated",
                    "August 2027 - December 2027",
                    "January 2028 - July 2028",
                    "August 2028 - December 2028",
                ],
                "January 2028 - July 2028",
            ),
            (
                "If you are currently enrolled in a university or program, when do you expect "
                "to graduate or complete your program?",
                [
                    "Before 2026",
                    "June 2027",
                    "December 2027",
                    "June 2028",
                    "December 2028",
                    "After 2030",
                    "N/A",
                ],
                "June 2028",
            ),
            (
                "Please re-confirm your expected university graduation time frame with the "
                "ability to work full time",
                [
                    "Before August 2023",
                    "August 2023 - August 2027",
                    "September 2027 - August 2028",
                    "September 2028 - October 2029",
                ],
                "September 2027 - August 2028",
            ),
            (
                "When do you graduate?",
                ["Graduated", "Before July 2027", "December 2027", "2028"],
                "2028",
            ),
            (
                "If you are currently enrolled in university or a program, what is your "
                "expected graduation date?",
                [
                    "Spring 2027",
                    "Fall 2027",
                    "Spring 2028",
                    "Fall 2028",
                    "Other",
                    "I am not currently enrolled",
                ],
                "Spring 2028",
            ),
        ]
        for label, options, expected in cases:
            f = self.pick(label, options, **june)
            self.assertEqual(
                (f["value"], f["source"]), (expected, "profile:education.graduation_year"), label
            )
        # Sans le mois dans le profil : il n'est jamais supposé (décision du 13/10) — la question
        # est à la personne, qui lit pourquoi.
        asked = self.pick(cases[0][0], cases[0][1])
        self.assertEqual(
            (asked["value"], asked["kind"], asked["flag"]), ("", "unknown", "a_remplir")
        )
        self.assertEqual(asked["source"], "profile:education.graduation_month")
        self.assertIn("mois", asked["advice"]["why"])
        self.assertNotIn("choices", asked["advice"])
        # Une liste d'années reste sûre même sans le mois.
        self.assertEqual(
            self.pick(
                "When do you graduate?", ["Graduated", "Before July 2027", "December 2027", "2028"]
            )["confidence"],
            "high",
        )

    def test_the_earliest_full_time_start_follows_graduation(self) -> None:
        label = (
            "Based on your expected graduation date, when is the earliest you are eligible to "
            "begin full-time employment (not internship employment) at HRT?"
        )
        options = ["August 2027", "February 2028", "August 2028", "February 2029"]
        f = self.pick(label, options, graduation_month=6)
        self.assertEqual((f["value"], f["confidence"]), ("August 2028", "medium"))
        self.assertEqual([c["value"] for c in f["advice"]["choices"]], ["February 2029"])

    def test_what_is_not_a_date_question_is_left_alone(self) -> None:
        self.assertIn(
            self.pick(
                "Will participating in an internship during this period push your expected "
                "graduation date back?",
                YES_NO,
            )["value"],
            ("", None),
        )
        # Aucune option ne contient la date : rien n'est forcé.
        self.assertIn(
            self.pick("What year will you graduate?", ["2024", "2025", "2026"])["value"], ("", None)
        )
        # Le lycée garde sa règle.
        school = self.pick(
            "When did you graduate from High School?",
            ["Before 2021", "2023", "2024", "2025"],
            high_school_year=2024,
        )
        self.assertEqual(
            (school["value"], school["source"]), ("2024", "profile:education.high_school_year")
        )


class StudiesAndResidenceRulesTests(unittest.TestCase):
    def test_the_degree_being_pursued_is_the_level_of_the_profile(self) -> None:
        for label, options, expected in (
            (
                "If you are enrolled in university, what degree are you currently pursuing?",
                [
                    "Bachelor's",
                    "Master's",
                    "MBA",
                    "PhD",
                    "Other (Associate’s, Bootcamp, etc)",
                    "N/A",
                ],
                "Bachelor's",
            ),
            (
                "What degree are you currently pursuing?",
                ["Bachelor’s", "Master’s", "PhD", "Postdoc"],
                "Bachelor’s",
            ),
        ):
            f = ask(label, SELECT, options, required=True)
            self.assertEqual(
                (f["value"], f["source"], f["confidence"]),
                (expected, "profile:education.degree", "high"),
                label,
            )
        master = ask(
            "What degree are you currently pursuing?",
            SELECT,
            ["Bachelor’s", "Master’s", "PhD"],
            p=profile(degree="MSc"),
        )
        self.assertEqual(master["value"], "Master’s")
        unknown = ask(
            "What degree are you currently pursuing?",
            SELECT,
            ["Bachelor’s", "Master’s"],
            p=profile(degree="Diplôme d'État"),
        )
        self.assertIn(unknown["value"], ("", None))

    def test_an_enrolled_question_that_is_not_yes_or_no_is_not_the_student_question(self) -> None:
        # « es-tu étudiant ? » est une question Oui / Non ; une liste qui parle d'inscription
        # sans en être une reste ouverte (profil, modèle, personne) — pas « choisie vide ».
        f = ask(
            "If you are enrolled in a program, which cohort are you part of?",
            SELECT,
            ["Cohort A", "Cohort B"],
            required=True,
        )
        self.assertEqual((f["kind"], f["value"]), ("unknown", ""))
        yes = ask("Are you currently a student?", SELECT, YES_NO, required=True)
        self.assertEqual((yes["kind"], yes["value"]), ("choice", "Yes"))

    def test_where_she_lives(self) -> None:
        countries = ["United Kingdom", "United States", "Austria", "Switzerland", "Other"]
        self.assertEqual(
            ask("What country are you currently residing?", SELECT, countries)["value"],
            "Switzerland",
        )
        # Oui / Non sur le lieu de résidence : le pays et la ville du profil (CH, Lausanne).
        for label, expected in (
            ("Are you currently located in the European Union?", "No"),
            ("Are you currently located in the US?", "No"),
            ("Are you currently located in Switzerland?", "Yes"),
            ("Are you located in London?", "No"),
            ("Are you located in Lausanne?", "Yes"),
        ):
            f = ask(label, SELECT, YES_NO, required=True)
            self.assertEqual(
                (f["value"], f["source"]),
                (
                    expected,
                    "profile:identity.country"
                    if "London" not in label and "Lausanne" not in label
                    else "profile:identity.city",
                ),
                label,
            )
        france = profile()
        france["identity"]["country"] = "FR"
        self.assertEqual(
            ask("Are you currently located in the European Union?", SELECT, YES_NO, p=france)[
                "value"
            ],
            "Yes",
        )
        # Un lieu que le code ne sait pas situer : rien.
        self.assertIn(ask("Are you located in the Bay Area?", SELECT, YES_NO)["value"], ("", None))

    def test_a_required_preferred_name_is_her_first_name_and_says_so(self) -> None:
        f = ask("Preferred First Name", required=True, name="preferred_name")
        self.assertEqual((f["value"], f["confidence"]), ("Test", "medium"))
        self.assertIn("prénom", f["advice"]["why"])
        self.assertEqual(ask("Preferred First Name", name="preferred_name")["value"], "")

    def test_the_languages_she_speaks(self) -> None:
        p = profile()
        p["spoken_languages"] = ["French", "English"]
        f = ask(
            "Please select all the languages you speak fluently.",
            MULTI,
            ["Arabic", "English", "French", "German"],
            p=p,
        )
        self.assertEqual(sorted(f["value"]), ["English", "French"])


class OtherPlatformLabelTests(unittest.TestCase):
    """Chantier 2 : hors Greenhouse, un champ ne se reconnaît plus à son nom technique
    (`first_name`) mais à son libellé. Relevés sur de vrais formulaires Lever."""

    def test_a_single_name_field_gets_first_and_last_name(self) -> None:
        first, last = BASE["identity"]["first_name"], BASE["identity"]["last_name"]
        for label in ("Full name", "Name", "Your full name", "Legal name", "Nom complet"):
            with self.subTest(label):
                f = ask(label, required=True, name="name")
                self.assertEqual((f["kind"], f["value"]), ("known", f"{first} {last}"))
                self.assertEqual(f["confidence"], "high")
        # Ce n'est ni le nom d'usage, ni celui d'une école ou d'une entreprise.
        for label in (
            "Preferred Name",
            "Name of your school",
            "Company name",
            "Name Pronunciation",
        ):
            with self.subTest(label):
                self.assertNotEqual(ask(label)["value"], f"{first} {last}")

    def test_a_missing_part_of_the_name_is_never_half_written(self) -> None:
        p = profile()
        p["identity"]["last_name"] = None
        f = ask("Full name", required=True, p=p, name="name")
        self.assertEqual((f["value"], f["flag"]), ("", "a_remplir"))

    def test_the_current_company_is_the_employer_of_the_profile(self) -> None:
        p = profile()
        p.setdefault("employment", {})["current"] = "Acme Robotics"
        for label in ("Current company", "Current employer", "Company"):
            with self.subTest(label):
                self.assertEqual(ask(label, p=p, name="org")["value"], "Acme Robotics")
        # « Company » seul ne désigne l'employeur que pour un champ libre court.
        self.assertNotEqual(ask("Company", SELECT, ["Acme Robotics", "Other"], p=p)["value"], "x")


if __name__ == "__main__":
    unittest.main()
