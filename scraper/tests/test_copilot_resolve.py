"""Copilote, jalon S1 — le cerveau : du RELEVÉ d'une page (extension) au dossier.

Entrées réelles : le schéma de l'API Greenhouse de Pinterest 7838577 et le relevé que le
script de page de l'extension produit sur ce même formulaire
(`tests/fixtures/copilot/pinterest_7838577_survey.json`, écrit par
`extension/src/page/survey.ts` — c'est le contrat entre les deux). Les attendus viennent de
la spec (docs/COPILOT-SPEC.md § 1, § 7.2, § 14.4) et du formulaire, pas d'un recalcul.
"""

from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

from apply import copilot
from apply import profile as prof
from apply.planner import SENSITIVE_WORK_NOTE, Planner, is_closed_sensitive
from tests.test_apply_pinterest import BANK, PROFILE, SCHEMAS, SUPPORT

FIXTURES = Path(__file__).parent / "fixtures" / "copilot"
SURVEY = json.loads((FIXTURES / "pinterest_7838577_survey.json").read_text(encoding="utf-8"))
SCHEMA = SCHEMAS["7838577"]
STATE, AUTH, SPONSOR, SUPPORT_Q = (
    "question_65859384",
    "question_66419505",
    "question_66419472",
    "question_66419499",
)
CONSENT = "page:gdpr_demographic_data_consent_given"
WHY = {"why_company": {"title": "why_company", "text": "I like {{company}}.", "sources": ["ben"]}}


class SpyLlm:
    """Modèle factice : note chaque prompt, répond toujours la même chose."""

    def __init__(self, answer: str = "Yes") -> None:
        self.prompts: list[str] = []
        self.answer = answer

    def complete(self, system: str, user: str, _max_tokens: int = 0) -> str:
        self.prompts.append(system + "\n" + user)
        return self.answer


def resolve(survey=SURVEY, *, schema=SCHEMA, profile=PROFILE, previous=None, llm=None, bank=BANK):
    return copilot.resolve(
        Planner(profile, bank, llm=llm),
        survey=survey,
        schema=schema,
        token="pinterest",
        job_id="7838577",
        previous=previous,
        url="https://job-boards.greenhouse.io/pinterest/jobs/7838577",
    )


def by_key(dossier: dict) -> dict[str, dict]:
    return {f["key"]: f for f in dossier["fields"]}


def question(key: str, label: str, **over) -> dict:
    return {
        "key": key,
        "label": label,
        "help": "",
        "type": "multi_value_single_select",
        "widget": "native_select",
        "options": ["Yes", "No"],
        "optionsState": "complete",
        "required": True,
        "visible": True,
        "group": None,
        "dependsOn": None,
        "prefilled": False,
        "from": ["dom"],
        **over,
    }


def page_only(*questions: dict) -> dict:
    return {
        "provider": "greenhouse",
        "step": {"index": 0, "count": 1, "title": None},
        "questions": list(questions),
    }


class EachQuestionFindsItsControlTests(unittest.TestCase):
    def test_api_questions_are_tied_to_the_controls_of_the_page(self) -> None:
        f = by_key(resolve())
        # Même nom des deux côtés ; question démographique : l'id de la page est son numéro ;
        # ville : l'API dit « location », la page « candidate-location ».
        self.assertEqual(f["first_name"]["survey_key"], "first_name")
        self.assertEqual(f[STATE]["survey_key"], STATE)
        self.assertEqual(f["demographic_29784"]["survey_key"], "29784")
        self.assertEqual(f["location"]["survey_key"], "candidate-location")
        self.assertEqual(f["resume"]["survey_key"], "resume")

    def test_each_field_says_which_control_it_is(self) -> None:
        f = by_key(resolve())
        self.assertEqual((f[STATE]["widget"], f[STATE]["step"]), ("react_select", 0))
        self.assertEqual(f["phone"]["widget"], "phone_intl")
        self.assertEqual(f["location"]["widget"], "combobox_remote")
        self.assertEqual(f["resume"]["widget"], "file")
        # La liste « Race » est multiple sur la page, pas dans l'API : la page fait foi.
        self.assertEqual(f["demographic_29784"]["type"], "multi_value_multi_select")

    def test_each_field_knows_its_rank_in_the_page(self) -> None:
        f = by_key(resolve())
        # Ordre du vrai formulaire : prénom, nom, e-mail, téléphone, ville, CV…
        on_page = sorted((x for x in f.values() if "rank" in x), key=lambda x: x["rank"])
        self.assertEqual(
            [x["key"] for x in on_page][:6],
            ["first_name", "last_name", "email", "phone", "location", "resume"],
        )
        self.assertEqual(on_page[-1]["key"], CONSENT)

    def test_classes_say_who_may_answer(self) -> None:
        f = by_key(resolve())
        self.assertEqual(f["first_name"]["class"], "plain")
        self.assertEqual(f[AUTH]["class"], "work_auth")
        self.assertEqual(f["demographic_29784"]["class"], "eeo")
        self.assertEqual(f[CONSENT]["class"], "attestation")

    def test_a_question_only_the_page_asks_joins_the_dossier(self) -> None:
        consent = by_key(resolve())[CONSENT]
        self.assertEqual(consent["survey_key"], "gdpr_demographic_data_consent_given")
        self.assertEqual((consent["kind"], consent["required"]), ("attestation", True))

    def test_the_city_carries_the_country_names_that_settle_homonyms(self) -> None:
        self.assertEqual(by_key(resolve())["location"]["hints"], {"country_names": ["Switzerland"]})


class HonestyTests(unittest.TestCase):
    """Un test par règle non négociable qui se joue dans le cerveau (spec § 14.4)."""

    def test_consent_boxes_are_never_ticked(self) -> None:
        dossier = resolve()
        boxes = [f for f in dossier["fields"] if f["kind"] == "attestation"]
        self.assertTrue(boxes)
        for box in boxes:
            self.assertIsNot(box["value"], True)

    def test_work_authorization_comes_from_the_profile_table_only(self) -> None:
        llm = SpyLlm("Yes")
        f = by_key(resolve(llm=llm))
        # Poste aux États-Unis ; profil : non autorisé, sponsoring requis.
        self.assertEqual((f[AUTH]["value"], f[SPONSOR]["value"]), ("No", "Yes"))
        for prompt in llm.prompts:
            self.assertNotIn("authorized to work", prompt)
            self.assertNotIn("sponsorship", prompt)

    def test_a_country_absent_from_the_profile_is_left_to_ben(self) -> None:
        profile = {**PROFILE, "work_authorization": {"CH": PROFILE["work_authorization"]["CH"]}}
        f = by_key(resolve(profile=profile, llm=SpyLlm("Yes")))
        self.assertEqual((f[AUTH]["value"], f[AUTH]["answered"]), ("", False))

    def test_a_degree_above_the_profile_is_never_claimed(self) -> None:
        survey = page_only(
            question("q_master", "Will you have obtained a Master's degree by June 2027?"),
            question("q_phd", "Are you currently pursuing a PhD?"),
        )
        f = by_key(resolve(survey, schema=None, llm=SpyLlm("Yes")))
        self.assertNotEqual(f["q_master"]["value"], "Yes")
        self.assertNotEqual(f["q_phd"]["value"], "Yes")

    def test_religion_and_family_are_never_prefilled(self) -> None:
        survey = page_only(
            question("q_religion", "What is your religion?", options=["A", "B", "Prefer not"]),
            question("q_family", "Marital status", options=["Single", "Married"]),
        )
        f = by_key(resolve(survey, schema=None, llm=SpyLlm("A")))
        for key in ("q_religion", "q_family"):
            self.assertIn(f[key]["value"], ("", [], None))

    def test_the_profile_is_closed(self) -> None:
        prof.closed_profile(PROFILE)  # le profil des tests passe
        for intruder in (
            {**PROFILE, "religion": "x"},
            {**PROFILE, "identity": {**PROFILE["identity"], "marital_status": "x"}},
            {**PROFILE, "family": {"children": 2}},
        ):
            with self.assertRaises(prof.ProfileNotAllowed) as caught:
                prof.closed_profile(intruder)
            self.assertNotIn("x", str(caught.exception).split(":")[-1].strip().split())

    def test_no_sensitive_answer_leaves_the_dossier(self) -> None:
        mark = "MARQUE-SENSIBLE-OUVERTE"
        profile = copy.deepcopy(PROFILE)
        profile["work_authorization"]["sponsorship_support"] = mark
        llm = SpyLlm("I like Pinterest a lot, and here is a long enough adapted answer.")
        logs: list[str] = []
        dossier = resolve(profile=profile, llm=llm, bank={**BANK, **WHY})
        summary = copilot.summary(dossier)
        logs.append(copilot.log_line(dossier))
        # Sensible OUVERTE : jamais dans le dossier (elle reste sur l'appareil).
        self.assertNotIn(mark, json.dumps(dossier, ensure_ascii=False))
        # (son champ porte une mention fixe, pas la réponse)
        self.assertEqual(by_key(dossier)[SUPPORT_Q]["value"], SENSITIVE_WORK_NOTE)
        # Sensibles FERMÉES : dans le champ du dossier, nulle part ailleurs.
        closed = [f["value"] for f in dossier["fields"] if f["kind"] == "sensitive" and f["value"]]
        self.assertIn("No", closed)
        for text in (*llm.prompts, *logs, json.dumps(summary), json.dumps(dossier.get("page"))):
            self.assertNotIn(mark, text)
            self.assertNotIn(SUPPORT, text)
            self.assertNotIn("I don't wish to answer", text)
            self.assertNotIn("Decline to self-identify", text)


class WithoutLossTests(unittest.TestCase):
    def test_what_ben_wrote_survives_a_new_survey(self) -> None:
        first = resolve()
        fields = by_key(first)
        fields[STATE].update(value="Kansas", edited=True, edited_at="2026-10-07T10:00:00+00:00")
        fields["question_65859383"].update(value="https://ada.example", edited=True)
        again = by_key(resolve(previous=first))
        self.assertEqual((again[STATE]["value"], again[STATE]["edited"]), ("Kansas", True))
        self.assertEqual(again["question_65859383"]["value"], "https://ada.example")

    def test_reviewed_survives_only_while_the_value_stands(self) -> None:
        first = resolve()
        fields = by_key(first)
        fields["first_name"]["reviewed_at"] = "2026-10-07T10:00:00+00:00"
        fields["last_name"]["reviewed_at"] = "2026-10-07T10:00:00+00:00"
        changed = {**PROFILE, "identity": {**PROFILE["identity"], "last_name": "Autre"}}
        again = by_key(resolve(previous=first, profile=changed))
        self.assertEqual(again["first_name"]["reviewed_at"], "2026-10-07T10:00:00+00:00")
        self.assertNotIn("reviewed_at", again["last_name"])

    def test_a_draft_already_written_is_not_asked_again(self) -> None:
        llm = SpyLlm("An adapted answer that is long enough to be kept by the planner.")
        survey = page_only(question("q_why", "Why are you interested in Acme?", type="textarea"))
        first = resolve(survey, schema=None, llm=llm, bank=WHY)
        self.assertEqual(len(llm.prompts), 1)
        resolve(survey, schema=None, llm=llm, bank=WHY, previous=first)
        self.assertEqual(len(llm.prompts), 1)


class WithoutTheApiTests(unittest.TestCase):
    def test_the_page_alone_is_enough(self) -> None:
        f = by_key(resolve(schema=None))
        self.assertEqual(f["first_name"]["value"], "Test")
        self.assertEqual(f["first_name"]["survey_key"], "first_name")
        self.assertEqual(f[AUTH]["kind"], "sensitive")
        # Sans l'API, les options d'une liste react-select sont inconnues : rien n'est choisi,
        # la question est traitée comme une sensible ouverte (à la personne, dans la page).
        self.assertFalse(is_closed_sensitive(f[AUTH]))
        self.assertNotIn(f[AUTH]["value"], ("Yes", "No"))


if __name__ == "__main__":
    unittest.main()
