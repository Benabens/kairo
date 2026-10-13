"""« Candidater » — questions sensibles FERMÉES (décision de Ben, 01/10/2026).

Remplace la règle « sensibles jamais en base » : Ben répond lui-même, dans la fiche, aux
questions sensibles fermées (Oui / Non et listes : visa, autorisation de travail,
sponsoring, EEO). La réponse vit dans le dossier de SA candidature. Priorité à l'envoi :
réponse donnée dans l'app > apply/profile.yaml (défaut pré-rempli) > vide. Une question
sensible OUVERTE (texte libre) reste hors de la base. Jamais dans un journal ni dans un
rapport d'essai ; les cases d'attestation ne sont toujours jamais cochées automatiquement.
"""

from __future__ import annotations

import json
import unittest
from unittest import mock

import apply_plan
import apply_runner
from apply import profile as prof
from apply.planner import Planner, dossier_hash, is_closed_sensitive
from tests.fakes import FakeDb

SELECT = "multi_value_single_select"
DECLINE = "Decline to self-identify"
RACE_ANSWER = "Réponse-de-test-origine"


def q(name: str, label: str, type_: str, required: bool = False, options: tuple = ()) -> dict:
    values = [{"label": o, "value": i} for i, o in enumerate(options)]
    return {
        "label": label,
        "required": required,
        "fields": [{"name": name, "type": type_, "values": values}],
    }


SCHEMA = {
    "title": "Software Engineer Intern",
    "company_name": "Acme",
    "location": {"name": "London"},
    "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/1",
    "metadata": [],
    "questions": [
        q("first_name", "First Name", "input_text", True),
        q("q_visa", "Visitor Visa", SELECT, False, ("Yes", "No")),
        q(
            "q_sponsor",
            "Will you require sponsorship to work in the UK?",
            SELECT,
            True,
            ("Yes", "No"),
        ),
        q("q_gender", "Gender", SELECT, False, ("Male", "Female", DECLINE)),
        q("q_veteran", "Veteran status", SELECT, False, ("I am a veteran", "I am not a veteran")),
        q("q_race", "Race / ethnicity (free text)", "input_text"),
        q("q_certify", "I certify that my answers are accurate", SELECT, True, ("Yes",)),
    ],
}
PROFILE = {
    "identity": {"first_name": "Test"},
    "work_authorization": {
        "visitor_visa_required": "no",
        "GB": {"authorized": "no", "sponsorship_required": "yes"},
    },
    "eeo": {"gender": DECLINE, "veteran": "I don't wish to answer", "race": RACE_ANSWER},
}


def build(profile: dict = PROFILE, previous: dict | None = None) -> dict:
    return Planner(profile, {}).build(SCHEMA, token="acme", job_id="1", previous=previous)


def by_key(dossier: dict) -> dict[str, dict]:
    return {f["key"]: f for f in dossier["fields"]}


def answered_in_the_app(dossier: dict, key: str, value: str) -> dict:
    """Ce que fait l'app quand Ben répond à une question sensible fermée (`withBenValue`)."""
    d = json.loads(json.dumps(dossier))
    by_key(d)[key].update(
        value=value, edited=True, answered=bool(value), edited_at="2026-10-01T12:00:00.000Z"
    )
    return d


class ClosedQuestionsArePrefilledFromTheLocalProfile(unittest.TestCase):
    def setUp(self) -> None:
        self.fields = by_key(build())

    def test_yes_no_and_list_answers_are_in_the_dossier(self) -> None:
        self.assertEqual(self.fields["q_visa"]["value"], "No")
        self.assertEqual(self.fields["q_sponsor"]["value"], "Yes")
        self.assertEqual(self.fields["q_gender"]["value"], DECLINE)
        for key in ("q_visa", "q_sponsor", "q_gender"):
            with self.subTest(key=key):
                f = self.fields[key]
                self.assertEqual(
                    (f["kind"], f["flag"], f["answered"]), ("sensitive", "sensitive", True)
                )
                self.assertTrue(is_closed_sensitive(f))
                self.assertNotIn("edited", f)  # un défaut, pas une réponse de Ben

    def test_a_local_answer_that_is_not_an_option_is_never_forced(self) -> None:
        veteran = self.fields["q_veteran"]
        self.assertEqual((veteran["value"], veteran["answered"]), ("", False))

    def test_without_a_local_answer_the_question_stays_empty(self) -> None:
        fields = by_key(build({"identity": {"first_name": "Test"}}))
        for key in ("q_visa", "q_sponsor", "q_gender", "q_veteran"):
            self.assertEqual((fields[key]["value"], fields[key]["answered"]), ("", False), key)

    def test_an_open_sensitive_question_still_never_stores_its_answer(self) -> None:
        dossier = build()
        race = by_key(dossier)["q_race"]
        self.assertFalse(is_closed_sensitive(race))
        self.assertTrue(race["answered"])
        self.assertNotIn(RACE_ANSWER, json.dumps(dossier, ensure_ascii=False))

    def test_attestation_boxes_are_still_never_ticked(self) -> None:
        self.assertEqual(self.fields["q_certify"]["kind"], "attestation")
        self.assertEqual(self.fields["q_certify"]["value"], "")


class BenAnswersInTheAppComeFirst(unittest.TestCase):
    def test_his_answer_survives_a_replan_against_the_local_profile(self) -> None:
        mine = answered_in_the_app(build(), "q_visa", "Yes")  # le profil local dit « no »
        visa = by_key(build(previous=mine))["q_visa"]
        self.assertEqual(visa["value"], "Yes")
        self.assertEqual((visa["edited"], visa["answered"]), (True, True))
        self.assertEqual(visa["edited_at"], "2026-10-01T12:00:00.000Z")
        self.assertEqual(visa["kind"], "sensitive")

    def test_an_answer_he_cleared_is_not_refilled_from_the_profile(self) -> None:
        mine = answered_in_the_app(build(), "q_gender", "")
        gender = by_key(build(previous=mine))["q_gender"]
        self.assertEqual((gender["value"], gender["answered"], gender["edited"]), ("", False, True))

    def test_a_changed_sensitive_answer_sends_the_dossier_back_to_validation(self) -> None:
        first = build({"identity": {"first_name": "Test"}})
        approved = {
            "apply_status": "approved",
            "dossier_hash": dossier_hash(first),
            "approved_at": "2026-09-30T20:00:00+00:00",
            "dossier": first,
        }
        refreshed = build(previous=first)  # le profil local répond désormais au visa
        self.assertEqual(dossier_hash(refreshed), dossier_hash(first))  # le hash l'ignore
        payload = apply_plan.replan_payload(refreshed, approved)
        self.assertNotEqual(payload["apply_status"], "approved")
        self.assertIsNone(payload["approved_at"])
        same = apply_plan.replan_payload(
            build({"identity": {"first_name": "Test"}}, first), approved
        )
        self.assertEqual(same["apply_status"], "approved")

    def test_the_local_profile_makes_a_dossier_stale_when_an_answer_changes(self) -> None:
        other = json.loads(json.dumps(PROFILE))
        other["work_authorization"]["visitor_visa_required"] = "yes"
        self.assertNotEqual(prof.fingerprint(other), prof.fingerprint(PROFILE))


MULTI = "multi_value_multi_select"
IDENTITY_OPTIONS = ("Prefer not to say", "Man", "Non-binary", "Woman")
SCHEMA_MULTI = {
    **SCHEMA,
    "questions": [
        q("first_name", "First Name", "input_text", True),
        q("q_identity", "Gender identity", MULTI, False, IDENTITY_OPTIONS),
    ],
}


class MultipleChoiceSensitiveQuestions(unittest.TestCase):
    """Question sensible fermée à CHOIX MULTIPLE (genre, origine sur certains formulaires) : la
    réponse de la personne est la LISTE de ses options. Constat du 13/10 : elle était effacée à
    la re-préparation, et la page gardait « ne pas répondre » à côté de sa vraie réponse."""

    def build(self, previous: dict | None = None) -> dict:
        profile = {"identity": {"first_name": "Test"}, "eeo": {"gender": "Prefer not to say"}}
        return Planner(profile, {}).build(SCHEMA_MULTI, token="acme", job_id="1", previous=previous)

    def answered(self, value: object) -> dict:
        d = json.loads(json.dumps(self.build()))
        by_key(d)["q_identity"].update(
            value=value, edited=True, answered=bool(value), edited_at="2026-10-13T12:00:00.000Z"
        )
        return d

    def test_her_answers_survive_a_replan_against_the_profile(self) -> None:
        for mine in (["Man"], ["Man", "Non-binary"]):
            with self.subTest(mine=mine):
                f = by_key(self.build(previous=self.answered(mine)))["q_identity"]
                self.assertEqual((f["value"], f["answered"], f["edited"]), (mine, True, True))
                self.assertEqual(f["kind"], "sensitive")

    def test_an_answer_she_cleared_is_not_refilled_from_the_profile(self) -> None:
        f = by_key(self.build(previous=self.answered([])))["q_identity"]
        self.assertEqual((f["value"], f["answered"], f["edited"]), ([], False, True))

    def test_at_send_time_one_option_is_sent_and_several_are_left_to_her(self) -> None:
        one = by_key(self.answered(["Man"]))["q_identity"]
        self.assertEqual(apply_runner.sensitive_value(one, {}), "Man")
        # L'exécuteur ne sait saisir qu'UNE réponse sensible : plusieurs, il n'en choisit aucune.
        several = by_key(self.answered(["Man", "Non-binary"]))["q_identity"]
        self.assertIsNone(apply_runner.sensitive_value(several, {}))
        forged = by_key(self.answered(["Autre chose"]))["q_identity"]
        self.assertIsNone(apply_runner.sensitive_value(forged, {}))


class DiversityAnswersInTheWordsOfTheFormTests(unittest.TestCase):
    """Questions de diversité (décision du 13/10 : « remplie à fond ») : la réponse qu'elle a
    choisie UNE fois se dit de plusieurs façons d'un formulaire à l'autre (« Male » / « Man »).
    L'option est retenue seulement si elle est SEULE à dire sa réponse — sinon la question lui
    est posée. Sans réponse choisie : rien n'est écrit, jamais un refus à sa place."""

    NOT_HISPANIC = {"eeo": {"hispanic": "No"}}

    def pick(self, key: str, answer: str, options: list[str], profile: dict | None = None):
        said = self.NOT_HISPANIC if profile is None else profile
        return prof.sensitive_option(options, answer, key=key, profile=said)

    def test_an_option_that_says_not_hispanic_needs_her_answer_to_that_question(self) -> None:
        # Relecture du 13/10 : « White (Not Hispanic or Latino) » était choisi sans lire sa
        # réponse à « hispanique ou latino » — faux pour qui a répondu oui.
        options = ["Asian (Not Hispanic or Latino)", "White (Not Hispanic or Latino)", "Hispanic"]
        white = "White (Not Hispanic or Latino)"
        said_no = {"eeo": {"hispanic": "No"}}
        self.assertEqual(self.pick("eeo.race", "White", options, said_no), white)
        for said in ({"eeo": {"hispanic": "Yes"}}, {"eeo": {}}, {}):
            self.assertIsNone(self.pick("eeo.race", "White", options, said), said)
        declined = {"eeo": {"hispanic": "Decline to self-identify"}}
        self.assertIsNone(self.pick("eeo.race", "White", options, declined))
        # Une option qui ne dit rien de plus que sa réponse n'a pas besoin de l'autre.
        self.assertEqual(self.pick("eeo.race", "White", ["Asian", "White"], {}), "White")

    def test_her_answer_is_found_under_another_wording(self) -> None:
        decline = "I don't wish to answer"
        cases = [
            ("eeo.gender", "Male", ["Man", "Woman", "Non-binary", decline], "Man"),
            ("eeo.gender", "Female", ["Man", "Woman", "Non-binary", decline], "Woman"),
            ("eeo.gender", "Man", ["Male", "Female", "Decline To Self Identify"], "Male"),
            (
                "eeo.race",
                "White",
                ["Asian (Not Hispanic or Latino)", "White (Not Hispanic or Latino)", decline],
                "White (Not Hispanic or Latino)",
            ),
            (
                "eeo.race",
                "Two or More Races",
                ["White", "Two or More Races (Not Hispanic or Latino)", decline],
                "Two or More Races (Not Hispanic or Latino)",
            ),
            (
                "eeo.veteran",
                "I am not a protected veteran",
                ["I am not a veteran", "I am a veteran", decline],
                "I am not a veteran",
            ),
            (
                "eeo.disability",
                "No, I do not have a disability and have not had one in the past",
                ["Yes, I have a disability", "No, I don't have a disability", decline],
                "No, I don't have a disability",
            ),
        ]
        for key, answer, options, expected in cases:
            with self.subTest(answer=answer, options=options):
                self.assertEqual(self.pick(key, answer, options), expected)

    def test_two_options_that_could_be_hers_are_never_chosen_between(self) -> None:
        self.assertIsNone(self.pick("eeo.gender", "Male", ["Cisgender man", "Transgender man"]))
        self.assertIsNone(
            self.pick("eeo.race", "Asian", ["East Asian", "South Asian", "Southeast Asian"])
        )
        self.assertIsNone(self.pick("eeo.race", "White", ["White British", "White Irish"]))
        # Une réponse qu'aucune famille ne connaît : mot pour mot, ou rien.
        self.assertIsNone(self.pick("eeo.gender", "Agender", ["Man", "Woman"]))
        # Et jamais hors des questions de diversité : le droit au travail reste mot pour mot.
        self.assertIsNone(prof.sensitive_option(["Man", "Woman"], "Male"))

    def test_choosing_not_to_answer_is_an_answer_she_gave(self) -> None:
        options = ["Man", "Woman", "Prefer not to say"]
        self.assertEqual(
            self.pick("eeo.gender", "Decline to self-identify", options), "Prefer not to say"
        )

    def test_without_an_answer_of_hers_nothing_is_written_on_the_form(self) -> None:
        schema = {**SCHEMA, "questions": [q("q_g", "Gender", SELECT, False, ("Man", "Woman"))]}
        for eeo in ({}, {"gender": "À REMPLIR"}, {"gender": ""}):
            f = Planner({"eeo": eeo}, {}).build(schema, token="acme", job_id="1")["fields"][0]
            self.assertEqual((f["value"], f["answered"], f["kind"]), ("", False, "sensitive"))
        said = Planner({"eeo": {"gender": "Male"}}, {}).build(schema, token="acme", job_id="1")
        self.assertEqual(said["fields"][0]["value"], "Man")


class AtSendTime(unittest.TestCase):
    """Priorité : réponse donnée dans l'app > apply/profile.yaml > vide."""

    def value(self, dossier: dict, key: str, profile: dict = PROFILE) -> str | None:
        return apply_runner.sensitive_value(by_key(dossier)[key], profile)

    def test_the_answer_given_in_the_app_is_sent_whatever_the_profile_says(self) -> None:
        self.assertEqual(self.value(answered_in_the_app(build(), "q_visa", "Yes"), "q_visa"), "Yes")

    def test_otherwise_the_prefilled_local_answer_is_sent(self) -> None:
        self.assertEqual(self.value(build(), "q_visa"), "No")
        self.assertEqual(self.value(build(), "q_gender"), DECLINE)

    def test_no_answer_anywhere_sends_nothing(self) -> None:
        self.assertIsNone(self.value(build(), "q_veteran"))
        self.assertIsNone(self.value(answered_in_the_app(build(), "q_visa", ""), "q_visa"))

    def test_a_value_that_is_not_an_option_is_never_sent(self) -> None:
        # Dossier d'avant la décision : la valeur d'un champ sensible était une note.
        legacy = build()
        by_key(legacy)["q_visa"]["value"] = "rempli depuis le profil local (droit au travail)"
        self.assertIsNone(self.value(legacy, "q_visa"))

    def test_an_open_question_is_still_read_in_the_local_profile_only(self) -> None:
        self.assertEqual(self.value(build(), "q_race"), RACE_ANSWER)
        self.assertIsNone(self.value(build(), "q_race", {"identity": {}}))


class NeverInLogsNorReports(unittest.TestCase):
    def setUp(self) -> None:
        self.dossier = answered_in_the_app(build(), "q_gender", "Female")

    def test_the_planner_log_never_shows_an_answer(self) -> None:
        opp = {
            "id": "o",
            "title": "T",
            "company": "Acme",
            "source": "ats:greenhouse:acme",
            "url": "https://job-boards.greenhouse.io/acme/jobs/1",
            "fit_verdict": None,
            "fit_gaps": [],
        }
        app = {
            "id": "a",
            "opportunity_id": "o",
            "apply_status": "ready",
            "dossier": self.dossier,
            "dossier_hash": self.dossier["hash"],
            "approved_at": None,
        }
        db, logs = FakeDb({"application": [app], "opportunity": [opp]}), []
        with mock.patch.object(apply_plan, "fetch_schema", lambda *_a: SCHEMA):
            apply_plan.plan_one(db, opp, planner=Planner(PROFILE, {}), force=False, log=logs.append)
        self.assertEqual(
            by_key(db.store["application"][0]["dossier"])["q_gender"]["value"], "Female"
        )
        self.assertNotRegex("\n".join(logs), rf"Female|{DECLINE}")

    def test_a_dump_on_the_terminal_masks_every_sensitive_answer(self) -> None:
        shown = by_key(apply_plan.masked(self.dossier))
        self.assertEqual(
            {k: f["value"] for k, f in shown.items() if f["kind"] == "sensitive"},
            {
                "q_visa": "•••",
                "q_sponsor": "•••",
                "q_gender": "•••",
                "q_veteran": "",
                "q_race": "•••",
            },
        )
        self.assertEqual(shown["first_name"]["value"], "Test")
        self.assertEqual(by_key(self.dossier)["q_gender"]["value"], "Female")  # l'original intact

    def test_the_dry_run_report_keeps_only_a_status(self) -> None:
        filler = apply_runner.FormFiller(page=None, profile=PROFILE, log=lambda _m: None)
        field = by_key(self.dossier)["q_gender"]
        filler.note(field, apply_runner.FIELD_FILLED, "Female", chosen="Female")
        filler.note(
            dict(field, key="q2"), apply_runner.FIELD_NO_OPTION, "Female", options=["Female"]
        )
        self.assertEqual(
            filler.report, {"q_gender": {"status": "filled"}, "q2": {"status": "no_option"}}
        )

    def test_a_failure_on_a_sensitive_field_is_reported_without_its_value(self) -> None:
        field = by_key(self.dossier)["q_gender"]
        why = apply_runner.problem_text(field, RuntimeError("did not find option 'Female'\nstack"))
        self.assertNotIn("Female", why)
        plain = apply_runner.problem_text(
            by_key(self.dossier)["first_name"], RuntimeError("boom\nstack")
        )
        self.assertEqual(plain, "boom")


if __name__ == "__main__":
    unittest.main()
