"""« Il ne devine plus : il demande » (décision de Ben du 13/10, après le premier vrai envoi).

Sur le VRAI formulaire de ce premier envoi (HRT, annonce wehrtyou/8257369, relevé et schéma
tels que le copilote les a lus), un test par devinette constatée ce jour-là. La règle : une
question de FAIT sur la personne (une date, un mois, une école, un employeur, comment elle a
connu l'entreprise, un bureau préféré) n'est jamais devinée — ni par une règle (« le plus
courant »), ni par un modèle (« le plus plausible »). Sans le fait dans son profil, la question
est « à toi », avec sa raison et les options de la page. Reste « à vérifier » ce qui INTERPRÈTE
un fait qu'elle a donné (« France » → « Europe » ; « Un ami m'en a parlé » → « Word of Mouth ») :
là seulement un modèle est consulté, avec ce fait et rien d'autre. Jamais sa discipline (13/10 au
soir) : la dire autrement, c'est en choisir une voisine — tests/test_copilot_discipline.py.

Le profil est fictif ; rien n'est codé pour une personne, une école ou un employeur.
"""

from __future__ import annotations

import unittest

from tests.test_copilot_fill_all import (
    DEADLINES,
    EMPLOYER,
    FULL_TIME,
    HIGH_SCHOOL,
    HOW_HEARD,
    OFFICE,
    SECOND_OFFICE,
    WHEN_HEARD,
    WHERE_SCHOOL,
    Model,
    fill,
    profile,
)

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]
# Ce que le modèle répondait le 13/10 : « le plus plausible », sans fait à l'appui.
GUESSES = {
    "When did you first hear": (
        "I have not heard of HRT before; this application is my first touchpoint",
        "Rien ne dit que tu connaissais HRT avant.",
        [],
    ),
    "How did you hear": ("Job Board (Handshake, WayUp, etc.)", "Une offre trouvée en ligne.", []),
    "Where did you attend high school": ("Europe", "Ton école est en Europe.", []),
    "Please select your top preferred": ("London", "L'offre est à Londres.", []),
    "If you equally prefer": ("New York", "L'autre lieu de l'offre.", []),
    "Based on your expected graduation date": ("August 2028", "Tu finis en 2028.", []),
    "Please list your current or most recent employer": (
        "Other - No Former Employment",
        "Aucun emploi dans ton profil.",
        [],
    ),
    "Do you have any upcoming offer deadlines": (
        "I have an offer with no deadline",
        "La moins engageante.",
        [],
    ),
}


def left_to_her(test: unittest.TestCase, f: dict, *, options: list[str] | None = None) -> None:
    """Le champ est « à toi » : vide, jamais écrit dans la page, et il dit pourquoi."""
    test.assertIn(f["value"], ("", None, []), f["label"])
    test.assertEqual(f["kind"], "unknown", f["label"])
    test.assertIn(f["flag"], ("a_remplir", "optionnel"), f["label"])
    test.assertTrue((f.get("advice") or {}).get("why"), f["label"])
    test.assertNotIn("choices", f.get("advice") or {}, f["label"])
    if options is not None:
        test.assertEqual(f.get("options"), options, f["label"])


class DatesAreNeverAssumedTests(unittest.TestCase):
    def test_the_months_of_her_studies_are_asked_not_september_and_june(self) -> None:
        # Constat : « September » et « June », « le plus courant ».
        f = fill()
        for key in ("page:start-month--0", "page:end-month--0"):
            left_to_her(self, f[key], options=MONTHS)
            self.assertIn("mois", f[key]["advice"]["why"])
        self.assertEqual(f["page:start-month--0"]["source"], "profile:education.start_month")
        self.assertEqual(f["page:end-month--0"]["source"], "profile:education.graduation_month")

    def test_a_month_she_gave_is_a_fact(self) -> None:
        f = fill(profile(start_month=9, graduation_month=7))
        start, end = f["page:start-month--0"], f["page:end-month--0"]
        self.assertEqual(
            (start["value"], start["confidence"], start["flag"]), ("September", "high", None)
        )
        self.assertEqual((end["value"], end["confidence"], end["flag"]), ("July", "high", None))

    def test_the_earliest_full_time_start_is_asked_without_her_graduation_month(self) -> None:
        # Constat : « August 2028 », en supposant une fin d'études en juin.
        f = fill(llm=Model(GUESSES))[FULL_TIME]
        left_to_her(self, f)
        self.assertIn("mois", f["advice"]["why"])
        self.assertIn("August 2028", f["options"])

    def test_with_her_graduation_month_the_first_date_after_it_is_proposed(self) -> None:
        f = fill(profile(graduation_month=7))[FULL_TIME]
        self.assertEqual(
            (f["value"], f["flag"], f["confidence"]), ("August 2028", "a_valider", "medium")
        )
        self.assertIn("juillet 2028", f["advice"]["why"])
        self.assertNotIn("supposé", f["advice"]["why"])


class FactsAboutHerAreNeverGuessedTests(unittest.TestCase):
    def setUp(self) -> None:
        self.model = Model(GUESSES)
        self.f = fill(llm=self.model)
        self.asked = {q["question"] for batch in self.model.asked for q in batch}

    def test_when_she_first_heard_of_the_company(self) -> None:
        # Constat : « I have not heard of HRT before » (faux).
        left_to_her(self, self.f[WHEN_HEARD])
        self.assertEqual(len(self.f[WHEN_HEARD]["options"]), 6)
        self.assertNotIn(self.f[WHEN_HEARD]["label"], self.asked)

    def test_how_she_heard_of_the_company_without_a_source_in_her_profile(self) -> None:
        left_to_her(self, self.f[HOW_HEARD])
        self.assertNotIn(self.f[HOW_HEARD]["label"], self.asked)

    def test_where_she_went_to_high_school_and_its_name(self) -> None:
        # Constat : « Europe », et le nom du lycée absent.
        left_to_her(self, self.f[WHERE_SCHOOL])
        self.assertIn("lycée", self.f[WHERE_SCHOOL]["advice"]["why"])
        self.assertNotIn(self.f[WHERE_SCHOOL]["label"], self.asked)
        left_to_her(self, self.f[HIGH_SCHOOL])

    def test_her_preferred_office(self) -> None:
        for key in (OFFICE, SECOND_OFFICE):
            left_to_her(self, self.f[key])
            self.assertNotIn(self.f[key]["label"], self.asked)

    def test_her_employer_and_her_other_offers(self) -> None:
        for key in (EMPLOYER, DEADLINES):
            left_to_her(self, self.f[key])
            self.assertNotIn(self.f[key]["label"], self.asked)

    def test_without_a_fact_to_read_the_model_is_not_even_called(self) -> None:
        # Ce profil ne dit aucun des faits que ce formulaire demande : aucun appel. (La discipline,
        # elle, n'est plus jamais lue par un modèle : tests/test_copilot_discipline.py.)
        self.assertEqual(self.asked, set())
        self.assertEqual(self.model.prompts, [])

    def test_no_answer_is_ever_presented_as_an_estimate(self) -> None:
        for f in self.f.values():
            self.assertNotIn("estimation", str((f.get("advice") or {}).get("why") or "").lower())
            self.assertFalse(str(f.get("source") or "").startswith("assumed"), f["label"])


class InterpretingAFactSheGaveTests(unittest.TestCase):
    """Ce qui reste « à vérifier » : dire, dans les mots de la liste, un fait de SON profil."""

    def test_her_high_school_country_is_read_as_a_region_of_the_list(self) -> None:
        model = Model(
            {"Where did you attend high school": ("Europe", "La France est en Europe.", [])}
        )
        f = fill(profile(high_school_country="France"), llm=model)[WHERE_SCHOOL]
        self.assertEqual(
            (f["value"], f["source"], f["confidence"], f["flag"]),
            ("Europe", "llm:choice", "medium", "a_valider"),
        )
        # La raison montre le fait brut, à côté de l'option choisie.
        self.assertIn("« France »", f["advice"]["why"])
        self.assertEqual(f["advice"]["basis"], "France")
        # Le modèle a reçu CE fait, pour CETTE question — et aucun autre.
        (question,) = [
            q for q in model.asked[0] if q["question"].startswith("Where did you attend")
        ]
        self.assertEqual(question["fact"], "Pays du lycée : France")
        self.assertNotIn("FAITS", model.prompts[0])
        for other in ("Lausanne", "EPFL", "2028", "Candidat", "t@example.com"):
            self.assertNotIn(
                other, model.prompts[0].split("QUESTIONS", 1)[1].split("Discipline")[0]
            )

    def test_her_employer_is_read_as_an_option_of_the_list(self) -> None:
        model = Model(
            {"Please list your current": ("Other - Research", "Un poste à l'université.", [])}
        )
        p = profile()
        p["employment"] = {"current": "EPFL — Teaching Assistant"}
        f = fill(p, llm=model)[EMPLOYER]
        self.assertEqual((f["value"], f["flag"]), ("Other - Research", "a_valider"))
        self.assertIn("« EPFL — Teaching Assistant »", f["advice"]["why"])

    def test_the_source_she_usually_gives_answers_how_she_heard(self) -> None:
        p = profile()
        p["application"] = {"heard_from": "Word of Mouth"}
        exact = fill(p)[HOW_HEARD]  # une option de la liste, mot pour mot : un fait, sûr
        self.assertEqual(
            (exact["value"], exact["source"], exact["confidence"], exact["flag"]),
            ("Word of Mouth", "profile:application.heard_from", "high", None),
        )
        # La seule option qui NOMME sa source : la sienne, sans modèle (« LinkedIn »).
        p["application"] = {"heard_from": "LinkedIn"}
        named = fill(p)[HOW_HEARD]
        self.assertEqual(
            (named["value"], named["confidence"]), ("Social Media (X, Linkedin, Instagram)", "high")
        )
        # Dite autrement : le modèle la lit dans les mots de la liste, à vérifier.
        p["application"] = {"heard_from": "Un ami m'en a parlé"}
        model = Model({"How did you hear": ("Word of Mouth", "C'est du bouche-à-oreille.", [])})
        read = fill(p, llm=model)[HOW_HEARD]
        self.assertEqual((read["value"], read["flag"]), ("Word of Mouth", "a_valider"))
        self.assertIn("« Un ami m'en a parlé »", read["advice"]["why"])
        # Sans modèle : la question reste à elle, et dit ce que son profil en sait.
        alone = fill(p)[HOW_HEARD]
        left_to_her(self, alone)
        self.assertIn("Un ami m'en a parlé", alone["advice"]["why"])
        # « Quand » n'est pas « comment » : sa source ne répond pas à cette question-là.
        self.assertIn(fill(p, llm=model)[WHEN_HEARD]["value"], ("", None))

    def test_a_reading_the_model_declines_stays_with_her(self) -> None:
        model = Model(
            {"Where did you attend high school": (None, "Aucune région ne correspond.", [])}
        )
        f = fill(profile(high_school_country="France"), llm=model)[WHERE_SCHOOL]
        left_to_her(self, f)

    def test_an_option_outside_the_list_is_thrown_away(self) -> None:
        model = Model({"Where did you attend high school": ("France", "x", [])})
        f = fill(profile(high_school_country="France"), llm=model)[WHERE_SCHOOL]
        left_to_her(self, f)


if __name__ == "__main__":
    unittest.main()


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


def kept(label: str, value: object, **more: object) -> dict:
    """Une réponse retenue, telle que la base la rend (`copilot_answer`, migration 116)."""
    return {
        "label": label,
        "value": value,
        "scope": "",
        "options": None,
        "profile_key": None,
    } | more


class RetainedAnswersTests(unittest.TestCase):
    """« Retenir pour mes prochaines candidatures » : ce qu'elle a répondu une fois, et demandé
    de garder, répond à la même question la fois suivante — sans la reposer, et comme SA
    réponse (« sûre »). Jamais ailleurs que là où elle s'écrit telle quelle."""

    WHEN = "When did you first hear about HRT?"

    def test_the_same_question_gets_her_answer_without_being_asked_again(self) -> None:
        rows = [kept(self.WHEN, "University Program", scope="Hudson River Trading")]
        f = fill(retained=rows)[WHEN_HEARD]
        self.assertEqual(
            (f["value"], f["kind"], f["source"], f["confidence"], f["flag"]),
            ("University Program", "choice", "retained", "high", None),
        )
        self.assertNotIn("advice", f)

    def test_an_answer_about_one_employer_is_not_given_to_another(self) -> None:
        rows = [kept(self.WHEN, "University Program", scope="Another Firm")]
        left_to_her(self, fill(retained=rows)[WHEN_HEARD])
        # La question nomme l'employeur : le dossier le dit, pour que sa réponse lui reste propre.
        self.assertEqual(fill()[WHEN_HEARD]["scope"], "employer")
        self.assertEqual(fill()[OFFICE]["scope"], "employer")
        self.assertNotIn("scope", fill()[WHERE_SCHOOL])

    def test_an_answer_that_is_not_an_option_here_is_not_forced(self) -> None:
        rows = [kept(self.WHEN, "At a career fair", scope="Hudson River Trading")]
        left_to_her(self, fill(retained=rows)[WHEN_HEARD])

    def test_a_month_she_retained_becomes_a_fact_of_her_profile(self) -> None:
        # Répondu une fois dans le bloc « Education » d'un formulaire : vaut pour tous.
        rows = [
            kept("End date month", "July", profile_key="education.graduation_month", options=MONTHS)
        ]
        f = fill(retained=rows)
        end = f["page:end-month--0"]
        self.assertEqual((end["value"], end["confidence"]), ("July", "high"))
        self.assertEqual(end["source"], "profile:education.graduation_month")
        # … y compris là où la question est posée autrement : la date à plein temps en découle.
        self.assertEqual(f[FULL_TIME]["value"], "August 2028")
        self.assertIn("juillet 2028", f[FULL_TIME]["advice"]["why"])

    def test_her_profile_comes_before_a_retained_answer(self) -> None:
        rows = [
            kept("End date month", "July", profile_key="education.graduation_month", options=MONTHS)
        ]
        f = fill(profile(graduation_month=6), retained=rows)
        self.assertEqual(f["page:end-month--0"]["value"], "June")

    def test_an_option_she_chose_in_a_list_is_not_taken_for_the_fact_itself(self) -> None:
        # « Europe » répond à CETTE liste ; ce n'est pas le pays de son lycée.
        rows = [
            kept(
                "Where did you attend high school/secondary school?",
                "Europe",
                profile_key="education.high_school_country",
                options=["North America", "Europe", "Asia"],
            )
        ]
        f = fill(retained=rows, llm=Model(GUESSES))
        self.assertEqual(
            (f[WHERE_SCHOOL]["value"], f[WHERE_SCHOOL]["source"]), ("Europe", "retained")
        )
        from apply import retained

        self.assertIsNone(retained.overlay(profile(), rows)["education"].get("high_school_country"))
        # Écrit en toutes lettres dans un champ libre, lui, est le fait.
        typed = [
            kept("Name of your high school", "Lycée Kléber", profile_key="education.high_school")
        ]
        self.assertEqual(
            retained.overlay(profile(), typed)["education"]["high_school"], "Lycée Kléber"
        )

    def test_only_a_month_is_read_as_a_month(self) -> None:
        # Relecture du 13/10 : « September 2028 », retenu pour la date à plein temps, devenait
        # le mois du diplôme ; une période (« January 2028 - July 2028 »), janvier.
        from apply import retained

        def month(value: object) -> object:
            row = kept("x", value, profile_key="education.graduation_month", options=[])
            return retained.overlay(profile(), [row])["education"].get("graduation_month")

        self.assertEqual([month("July"), month("juillet"), month("7"), month(7)], [7, 7, 7, 7])
        for other in ("September 2028", "January 2028 - July 2028", "Summer 2028", "sept", ""):
            self.assertIsNone(month(other), other)
        # La question « le plus tôt à plein temps » ne dit pas le mois du diplôme : elle ne se
        # présente pas comme lui.
        self.assertNotEqual(fill()[FULL_TIME]["source"], "profile:education.graduation_month")

    def test_never_on_a_sensitive_question_nor_a_consent(self) -> None:
        from tests.test_copilot_fill_all import ONE_ROLE, VISA

        p = profile()
        del p["work_authorization"]["GB"]  # le profil ne répond pas : la question reste à elle
        rows = [
            kept(
                "Will you now, or in the future, require visa sponsorship to legally work in the "
                "country specified for this position?",
                "No",
            ),
            kept("What is your gender?", "Man"),
        ]
        f = fill(p, retained=rows)
        self.assertEqual((f[VISA]["value"], f[VISA]["kind"]), ("", "sensitive"))
        self.assertIn(f[ONE_ROLE]["value"], ("", None, []))
        for x in f.values():
            if x["kind"] in ("sensitive", "attestation"):
                self.assertNotEqual(x.get("source"), "retained", x["label"])


class TheDossierRemembersWhatIsRetainedTests(unittest.TestCase):
    def test_the_mark_of_a_retained_answer_survives_a_new_survey(self) -> None:
        # L'app marque le champ (`retained_at`) : au relevé suivant, le panneau le dit toujours.
        from apply import copilot
        from apply.planner import Planner
        from tests.test_copilot_fill_all import LISTS, SCHEMA, SURVEY, URL

        first = copilot.resolve(
            Planner(profile(), {}, llm=None),
            survey=SURVEY,
            schema=SCHEMA,
            token="wehrtyou",
            job_id="8257369",
            url=URL,
            education=LISTS,
        )
        for x in first["fields"]:
            if x["key"] == WHEN_HEARD:
                x.update(
                    kind="choice",
                    value="University Program",
                    edited=True,
                    retained_at="2026-10-13T15:00:00.000Z",
                )
        again = fill(previous=first)[WHEN_HEARD]
        self.assertEqual(
            (again["value"], again["edited"], again["retained_at"]),
            ("University Program", True, "2026-10-13T15:00:00.000Z"),
        )


class OneRuleInThreeLanguagesTests(unittest.TestCase):
    """Les gardes des réponses retenues existent en SQL (la base refuse), en TypeScript (l'app
    ne propose pas) et en Python (le cerveau ne rejoue pas). Ce sont les MÊMES : un écart
    laisserait retenir une réponse que rien ne rejoue — ou l'inverse."""

    def setUp(self) -> None:
        import re
        from pathlib import Path

        from apply import retained

        root = Path(__file__).resolve().parents[2]
        self.re, self.retained = re, retained
        self.sql = (root / "supabase/migrations/116_copilot_answer.sql").read_text("utf-8")
        self.app = (root / "app/src/lib/copilot.ts").read_text("utf-8")
        self.fake = (root / "app/src/lib/__tests__/copilot-fixture.mts").read_text("utf-8")

    def test_what_is_never_retained(self) -> None:
        in_db = self.re.search(r"label !~\* '(\(.+?\))'", self.sql).group(1)
        # Postgres écrit les limites de mot « \m » et « \M » ; ailleurs « \b ».
        in_db = in_db.replace(r"\m", r"\b").replace(r"\M", r"\b")
        self.assertEqual(self.retained._RX_NEVER_KEPT.pattern, in_db)
        in_app = self.re.search(r"const NEVER_RETAINED = /(.+)/i;", self.app).group(1)
        self.assertEqual(in_app, in_db)
        in_fake = self.re.search(r"const NEVER_KEPT = /(.+)/i;", self.fake).group(1)
        self.assertEqual(in_fake, in_db)

    def test_the_guard_covers_all_that_the_brain_keeps_from_a_model(self) -> None:
        # Relecture du 13/10 : « allowed to work », « green card », « marital status », « Sexe »
        # passaient la garde — une réponse de droit au travail aurait été gardée en clair.
        never = [
            "Are you allowed to work in Switzerland without restriction?",
            "Are you entitled to work in the UK?",
            "Are you eligible to work in the EU?",
            "Do you hold a green card or are you a permanent resident?",
            "Do you have refugee or asylum status?",
            "What is your residence permit status?",
            "Are you legally able to work here?",
            "Marital status",
            "Date of birth",
            "Sexe",
            "Are you male or female?",
            "Do you identify as transgender?",
            "Passport number",
            "Social security number",
        ]
        for label in never:
            self.assertTrue(self.retained._RX_NEVER_KEPT.search(label), label)
        # Et tout ce que le cerveau garde d'un modèle parce que c'est sensible (les notes et les
        # scores, eux, ne le sont pas : ils se retiennent).
        from tests.test_copilot_fill_all import JudgeableTests

        graded = self.re.compile(r"gpa|grade|classification|rating|sat\b|act\b|score", self.re.I)
        import inspect

        source = inspect.getsource(JudgeableTests.test_never_asked)
        labels = self.re.findall(r'\(\s*"([^"]{8,})",\s*(?:yes_no|\[)', source)
        self.assertGreater(len(labels), 10)
        consent = self.re.compile(r"keep your application|job alerts|background check", self.re.I)
        for label in labels:
            if graded.search(label) or consent.search(label) or "confirm" in label.lower():
                continue
            if label in (
                "Which group do you belong to?",
                "Data protection",
                "What best describes you?",
            ):
                continue  # gardées par leurs OPTIONS, pas par leur libellé
            self.assertTrue(self.retained._RX_NEVER_KEPT.search(label), label)

    def test_the_profile_facts_a_retained_answer_may_complete(self) -> None:
        listed = self.re.search(
            r"const RETAINED_FACTS: readonly string\[\] = \[(.+?)\];", self.app, self.re.S
        ).group(1)
        self.assertEqual(
            sorted(self.re.findall(r'"([a-z_.]+)"', listed)), sorted(self.retained._FACTS)
        )
        # Tous d'une section que la base admet, jamais d'une section sensible.
        allowed = self.re.search(r"profile_key ~ '\^\((.+?)\)", self.sql).group(1).split("|")
        for dotted in self.retained._FACTS:
            self.assertIn(dotted.split(".")[0], allowed, dotted)
        self.assertNotIn("eeo", allowed)
        self.assertNotIn("work_authorization", allowed)

    def test_the_ways_of_not_answering(self) -> None:
        from apply import profile as prof

        in_app = self.re.search(r"return /(.+)/i\.test\(option\);", self.app).group(1)
        self.assertEqual(in_app, prof._DECLINE_RX.pattern)
