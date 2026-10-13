"""Copilote — droit au travail et sponsoring PAR PAYS (série du 13/10, point 21).

Constat : pour un poste à Londres, le risque d'un « No » à « Will you require sponsorship? »
alors qu'un citoyen français a besoin d'un visa au Royaume-Uni. Le compte déclare déjà, dans
Réglages, les pays où il travaille sans visa et ceux où il lui en faut un (migration 090) : ces
deux listes répondent là où le profil candidat est muet, et retiennent une réponse qui les
contredit. Jamais devinée, jamais un modèle, jamais dans un prompt.
"""

from __future__ import annotations

import copy
import unittest
from unittest import mock

import copilot_worker as worker
from apply import copilot, work_rights
from apply.planner import Planner, Question
from tests.fakes import FakeDb
from tests.test_apply_pinterest import BANK, PROFILE
from tests.test_copilot_resolve import SCHEMA, SURVEY, question
from tests.test_copilot_worker import (
    TASK,
    USER,
    OtherPlatformTests,
    _Queue,
    fields,
    lever_question,
)

SELECT = "multi_value_single_select"
YES_NO = ["Yes", "No"]
LONDON = {"title": "Quant Intern", "company": "Jump", "location": "London, England, United Kingdom"}
ZURICH = {"title": "Quant Intern", "company": "Jump", "location": "Zurich, CH"}
DUBLIN = {"title": "Quant Intern", "company": "Jump", "location": "Dublin, Ireland"}
SINGAPORE = {"title": "Quant Intern", "company": "Jump", "location": "Singapore, Singapore"}
SPONSOR = "Will you now or in the future require sponsorship for employment visa status?"
RIGHT = "Are you legally authorized to work in the country in which you are applying?"
# Ce qu'un citoyen français qui étudie en Suisse déclare dans Réglages.
RIGHTS = work_rights.Rights.declared(work=["EU", "CH"], visa=["GB", "US"])


def profile(**work_authorization) -> dict:
    p = copy.deepcopy(PROFILE)
    p["work_authorization"] = work_authorization
    return p


def ask(label: str, job: dict, *, p: dict, rights: work_rights.Rights | None = RIGHTS) -> dict:
    q = Question(label=label, name="q", type=SELECT, required=True, options=list(YES_NO))
    return Planner(p, {}, llm=None, rights=rights).field_for(q, job)


class RightsTests(unittest.TestCase):
    def test_what_the_account_declared_for_a_country(self) -> None:
        self.assertEqual(RIGHTS.of("CH"), {"authorized": "yes", "sponsorship_required": "no"})
        self.assertEqual(RIGHTS.of("GB"), {"authorized": "no", "sponsorship_required": "yes"})
        # Un État membre vaut ce que le compte dit de l'Union.
        self.assertEqual(RIGHTS.of("IE"), {"authorized": "yes", "sponsorship_required": "no"})
        self.assertEqual(RIGHTS.of("EU"), {"authorized": "yes", "sponsorship_required": "no"})

    def test_a_country_the_account_did_not_declare_says_nothing(self) -> None:
        self.assertIsNone(RIGHTS.of("SG"))
        self.assertIsNone(work_rights.Rights.declared(work=[], visa=[]).of("GB"))
        # Déclaré des deux côtés : il se contredit, donc rien.
        both = work_rights.Rights.declared(work=["GB"], visa=["GB"])
        self.assertIsNone(both.of("GB"))
        # L'Union en partie seulement : rien pour « l'Union », le pays lui-même répond.
        partial = work_rights.Rights.declared(work=["FR", "DE"], visa=[])
        self.assertIsNone(partial.of("EU"))
        self.assertEqual(partial.of("FR")["authorized"], "yes")
        self.assertIsNone(partial.of("IE"))

    def test_what_is_not_a_country_code_is_ignored(self) -> None:
        odd = work_rights.Rights.declared(work=["Suisse", "", None, "ch"], visa="GB")
        self.assertEqual(odd.of("CH")["authorized"], "yes")
        self.assertIsNone(odd.of("GB"))


class PlannerTests(unittest.TestCase):
    def test_a_french_citizen_needs_a_visa_in_the_united_kingdom(self) -> None:
        # Le profil candidat ne dit rien du Royaume-Uni : les pays déclarés répondent.
        p = profile(EU={"authorized": "yes", "sponsorship_required": "no"})
        sponsor = ask(SPONSOR, LONDON, p=p)
        self.assertEqual(
            (sponsor["kind"], sponsor["value"], sponsor["answered"]), ("sensitive", "Yes", True)
        )
        self.assertEqual(sponsor["profile_key"], "work_authorization.GB.sponsorship_required")
        self.assertIn("Royaume-Uni", sponsor["advice"]["why"])
        right = ask(RIGHT, LONDON, p=p)
        self.assertEqual((right["value"], right["answered"]), ("No", True))

    def test_where_she_works_without_a_visa_the_answer_is_the_other_one(self) -> None:
        p = profile()
        self.assertEqual(ask(SPONSOR, ZURICH, p=p)["value"], "No")
        self.assertEqual(ask(RIGHT, ZURICH, p=p)["value"], "Yes")
        self.assertEqual(ask(SPONSOR, DUBLIN, p=p)["value"], "No")

    def test_a_country_named_by_the_question_wins_over_the_country_of_the_role(self) -> None:
        f = ask("Do you require sponsorship to work in the United Kingdom?", ZURICH, p=profile())
        self.assertEqual(f["value"], "Yes")

    def test_a_profile_that_contradicts_the_declared_countries_is_not_written(self) -> None:
        # Le cas du 13/10 : le profil candidat dit « pas de sponsoring » au Royaume-Uni, alors
        # que le compte y déclare avoir besoin d'un visa. Aucune des deux n'est écrite.
        p = profile(GB={"authorized": "yes", "sponsorship_required": "no"})
        for label in (SPONSOR, RIGHT):
            f = ask(label, LONDON, p=p)
            self.assertEqual((f["value"], f["answered"]), ("", False), label)
            self.assertIn("se contredit", f["advice"]["why"])
            self.assertIn("Royaume-Uni", f["advice"]["why"])
        # … et la réponse elle-même n'est pas dans la raison.
        self.assertNotRegex(ask(SPONSOR, LONDON, p=p)["advice"]["why"], r"\b(Yes|No|oui|non)\b")

    def test_a_profile_that_agrees_is_written_as_before(self) -> None:
        p = profile(GB={"authorized": "no", "sponsorship_required": "yes"})
        f = ask(SPONSOR, LONDON, p=p)
        self.assertEqual((f["value"], f["answered"]), ("Yes", True))
        self.assertNotIn("advice", f)

    def test_an_undeclared_country_stays_with_the_profile_or_with_the_person(self) -> None:
        mine = profile(SG={"authorized": "no", "sponsorship_required": "yes"})
        self.assertEqual(ask(SPONSOR, SINGAPORE, p=mine)["value"], "Yes")
        f = ask(SPONSOR, SINGAPORE, p=profile())
        self.assertEqual((f["value"], f["answered"]), ("", False))

    def test_without_declared_countries_nothing_changes(self) -> None:
        p = profile(GB={"authorized": "yes", "sponsorship_required": "no"})
        for rights in (None, work_rights.Rights.declared(work=[], visa=[])):
            self.assertEqual(ask(SPONSOR, LONDON, p=p, rights=rights)["value"], "No")
            self.assertEqual(ask(SPONSOR, LONDON, p=profile(), rights=rights)["value"], "")

    def test_a_role_in_several_countries_is_answered_only_when_they_all_agree(self) -> None:
        both = {**LONDON, "location": "London, United Kingdom; New York, NY, United States"}
        self.assertEqual(ask(SPONSOR, both, p=profile())["value"], "Yes")
        mixed = {**LONDON, "location": "London, United Kingdom; Zurich, Switzerland"}
        f = ask(SPONSOR, mixed, p=profile())
        self.assertEqual((f["value"], f["answered"]), ("", False))

    def test_other_sensitive_questions_are_untouched(self) -> None:
        p = copy.deepcopy(PROFILE)
        q = Question(
            label="Gender", name="gender", type=SELECT, required=False, options=["Male", "Female"]
        )
        with_rights = Planner(p, {}, llm=None, rights=RIGHTS).field_for(q, LONDON)
        without = Planner(p, {}, llm=None).field_for(q, LONDON)
        self.assertEqual(with_rights, without)


class ReviewTests(unittest.TestCase):
    """Ce que la relecture a trouvé (13/10) : chaque cas, rouge d'abord."""

    def test_a_derived_answer_is_to_be_checked_never_sure(self) -> None:
        # Tirée des pays déclarés : une lecture, pas la réponse qu'elle a donnée à cette
        # question. Le panneau la montre « à vérifier » (confiance moyenne).
        derived = ask(SPONSOR, LONDON, p=profile())
        self.assertEqual((derived["value"], derived["confidence"]), ("Yes", "medium"))
        # Sa propre réponse du profil candidat, elle, reste sûre.
        own = ask(
            SPONSOR, LONDON, p=profile(GB={"authorized": "no", "sponsorship_required": "yes"})
        )
        self.assertEqual((own["value"], own["confidence"]), ("Yes", "high"))

    def test_the_name_of_the_employer_is_not_the_country_of_the_question(self) -> None:
        # « Swiss Re » à Londres : la question porte sur le pays du poste, pas sur la Suisse.
        job = {**LONDON, "company": "Swiss Re"}
        label = "Will you require sponsorship to work for Swiss Re?"
        f = ask(label, job, p=profile())
        self.assertEqual(f["profile_key"], "work_authorization.GB.sponsorship_required")
        self.assertEqual(f["value"], "Yes")
        # Le pays que la question NOMME, hors du nom de l'employeur, vaut toujours.
        named = "Will you require sponsorship to work for Swiss Re in Switzerland?"
        self.assertEqual(ask(named, job, p=profile())["value"], "No")

    def test_an_open_question_keeps_nothing_of_the_declared_countries(self) -> None:
        # Une question ouverte : sa réponse ne vit pas en base — ni tirée des pays déclarés,
        # ni dite dans une raison.
        q = Question(label=SPONSOR, name="q", type="input_text", required=True, options=[])
        with_rights = Planner(profile(), {}, llm=None, rights=RIGHTS).field_for(q, LONDON)
        without = Planner(profile(), {}, llm=None).field_for(q, LONDON)
        self.assertEqual(with_rights, without)
        self.assertNotIn("advice", with_rights)

    def test_a_question_only_the_page_asks_follows_the_same_rule(self) -> None:
        # Greenhouse : une question que l'API ne donne pas, lue dans la page. Le poste est aux
        # États-Unis (déclarés « avec visa ») et le profil candidat n'en dit rien.
        p = copy.deepcopy(PROFILE)
        p["work_authorization"] = {"EU": {"authorized": "yes", "sponsorship_required": "no"}}
        survey = copy.deepcopy(SURVEY)
        survey["questions"].append(
            question("page_sponsor", "Will you require visa sponsorship to work here?")
        )
        dossier = copilot.resolve(
            Planner(p, BANK, llm=None, rights=RIGHTS),
            survey=survey,
            schema=SCHEMA,
            token="pinterest",
            job_id="7838577",
            url="https://job-boards.greenhouse.io/pinterest/jobs/7838577",
        )
        f = next(f for f in dossier["fields"] if f.get("survey_key") == "page_sponsor")
        self.assertEqual((f["kind"], f["value"], f["answered"]), ("sensitive", "Yes", True))


class WorkerTests(unittest.TestCase):
    """La tâche d'un compte lit SES pays déclarés (table `profile`), jamais ceux d'un autre."""

    def db(self, *, mine: dict | None, other: dict | None = None) -> FakeDb:
        rows = OtherPlatformTests.lever(self).store
        rows["copilot_run"][0]["survey"]["questions"].append(
            lever_question(
                "cards[7][field0]",
                SPONSOR,
                type="multi_value_single_select",
                widget="radio_group",
                options=["Yes", "No"],
                optionsState="complete",
            )
        )
        rows["my_opportunity"][0]["location"] = "London, England, United Kingdom"
        rows["profile"] = [
            {"user_id": user, **row} for user, row in ((USER, mine), ("user-other", other)) if row
        ]
        return FakeDb(rows)

    def sponsorship(self, db: FakeDb) -> dict:
        queue = _Queue(dict(TASK))
        local = profile(EU={"authorized": "yes", "sponsorship_required": "no"})
        with mock.patch.object(worker.prof, "load_profile", lambda: local):
            done = worker.run_once(
                lambda user: queue if user is None else db,
                "claude-cli",
                "mac:claude-cli",
                account=worker.local_account(BANK, None),
                log=[].append,
            )
        self.assertEqual(done, 1)
        self.assertEqual(queue.updates[-1][3]["status"], "done", queue.updates[-1][3])
        return fields(db)["cards[7][field0]"]

    def test_the_declared_countries_of_the_account_answer(self) -> None:
        f = self.sponsorship(
            self.db(mine={"work_countries": ["EU", "CH"], "visa_countries": ["GB"]})
        )
        self.assertEqual((f["kind"], f["value"], f["answered"]), ("sensitive", "Yes", True))

    def test_retained_answers_do_not_drop_the_declared_countries(self) -> None:
        # Un compte qui a des réponses retenues : le planificateur est refait avec son profil
        # complété — ses pays déclarés (et ses documents) doivent suivre.
        db = self.db(mine={"work_countries": ["EU", "CH"], "visa_countries": ["GB"]})
        db.store["copilot_answer"] = [
            {
                "user_id": USER,
                "label": "Favourite colour",
                "value": "Blue",
                "options": None,
                "scope": "",
                "profile_key": None,
                "updated_at": "2026-10-13T10:00:00+00:00",
            }
        ]
        f = self.sponsorship(db)
        self.assertEqual((f["value"], f["answered"]), ("Yes", True))

    def test_the_countries_of_another_account_are_not_mine(self) -> None:
        f = self.sponsorship(
            self.db(mine=None, other={"work_countries": [], "visa_countries": ["GB"]})
        )
        self.assertEqual((f["value"], f["answered"]), ("", False))

    def test_an_account_that_declared_nothing_changes_nothing(self) -> None:
        f = self.sponsorship(self.db(mine={"work_countries": [], "visa_countries": []}))
        self.assertEqual((f["value"], f["answered"]), ("", False))
        self.assertIsNone(worker.declared_rights(FakeDb({}), USER))


if __name__ == "__main__":
    unittest.main()
