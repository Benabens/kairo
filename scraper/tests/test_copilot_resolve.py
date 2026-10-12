"""Copilote, jalon S1 — le cerveau : du RELEVÉ d'une page (extension) au dossier.

Entrées réelles : le schéma de l'API Greenhouse de Pinterest 7838577 et le relevé que le
script de page de l'extension produit sur ce même formulaire
(`tests/fixtures/copilot/pinterest_7838577_survey.json`, écrit par
`extension/src/page/survey.ts` — c'est le contrat entre les deux). Les attendus viennent de
la spec (docs/COPILOT-SPEC.md § 1, § 7.2, § 14.4) et du formulaire, pas d'un recalcul.

Formulaire personnalisé hébergé par l'employeur : Jane Street 8589868002, sur janestreet.com.
Ses deux relevés (`janestreet_8589868002_survey*.json` : bloc « étudiant » replié, puis révélé
par « student = Yes ») sont ceux que l'extension a postés sur le témoin rejoué du banc
(`KAIRO_BENCH_DETAIL=1 npx playwright test --project=e2e tests/e2e/witnesses.spec.ts -g
janestreet`, puis `surveys` de `test-results/bench/janestreet-swe-london.detail.json`).
"""

from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

import copilot_worker
from apply import attestation as att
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

JANE_URL = "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002"
JANE_SCHEMA = json.loads(
    (FIXTURES.parent / "greenhouse_janestreet_8589868002.json").read_text(encoding="utf-8")
)
JANE_FOLDED, JANE_STUDENT = (
    json.loads((FIXTURES / name).read_text(encoding="utf-8"))
    for name in ("janestreet_8589868002_survey.json", "janestreet_8589868002_survey_student.json")
)
SCHOOL_ALIASES = [
    "Ecole Polytechnique Fédérale de Lausanne",
    "Swiss Federal Institute of Technology",
]
# Profil fictif du banc (« Ada Martin », extension/tests/e2e/ada/profile.yaml) : ce qu'il en
# faut ici.
ADA = {
    "identity": {
        "first_name": "Ada",
        "last_name": "Martin",
        "email": "ada.martin@example.org",
        "university_email": "ada.martin@epfl.example",
        "phone": "+41 21 555 01 02",
        "city": "Lausanne",
        "country": "CH",
    },
    "links": {"linkedin": "https://www.linkedin.com/in/ada-martin-example"},
    "education": {
        "school": "EPFL",
        "school_aliases": SCHOOL_ALIASES,
        "degree": "Bachelor of Science",
        "field": "Computer Science",
        "start_year": 2024,
        "graduation_year": 2027,
        "high_school_year": 2024,
    },
    "employment": {"current": "EPFL — Teaching Assistant"},
    "work_authorization": {
        "visitor_visa_required": "no",
        "GB": {"authorized": "no", "sponsorship_required": "yes"},
    },
}
WHY = {"why_company": {"title": "why_company", "text": "I like {{company}}.", "sources": ["ben"]}}


class SpyLlm:
    """Modèle factice : note chaque prompt, répond toujours la même chose."""

    def __init__(self, answer: str = "Yes") -> None:
        self.prompts: list[str] = []
        self.answer = answer

    def complete(self, system: str, user: str, _max_tokens: int = 0) -> str:
        self.prompts.append(system + "\n" + user)
        return self.answer


def resolve(
    survey=SURVEY,
    *,
    schema=SCHEMA,
    profile=PROFILE,
    previous=None,
    llm=None,
    bank=BANK,
    attestation=None,
):
    return copilot.resolve(
        Planner(profile, bank, llm=llm),
        survey=survey,
        schema=schema,
        token="pinterest",
        job_id="7838577",
        previous=previous,
        url="https://job-boards.greenhouse.io/pinterest/jobs/7838577",
        attestation=attestation,
    )


# Les dix règles de Ben (« cocher pour moi » partout), et de quoi en changer une.
ALL_CHECK = dict.fromkeys(att.TYPES, "check")


def rules(choices: dict | None = None, wordings: dict | None = None) -> dict:
    return {"choices": ALL_CHECK if choices is None else choices, "wordings": wordings or {}}


def box(key: str, label: str, **over) -> dict:
    """Une case à cocher de la page, comme la relève l'extension."""
    return question(key, label, type="checkbox", widget="checkbox", options=None, **over)


def jane(survey=JANE_STUDENT, *, profile=ADA, previous=None):
    return copilot.resolve(
        Planner(profile, {}, llm=None),
        survey=survey,
        schema=JANE_SCHEMA,
        token="janestreet",
        job_id="8589868002",
        previous=previous,
        url=JANE_URL,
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


class ConsentBoxRuleTests(unittest.TestCase):
    """Cases de consentement : cochées seulement par la règle écrite de la personne, par type
    (spec § 7.5, migration 083). Les formulations viennent des vrais formulaires du banc."""

    RETAIN = (
        "By checking this box, I agree to allow JetBrains to retain my data for future "
        "opportunities for employment for up to 2190 days after the conclusion of consideration "
        "of my current application for employment."
    )

    def one(self, q: dict, given=None, previous=None) -> dict:
        dossier = resolve(page_only(q), schema=None, attestation=given, previous=previous)
        fields = by_key(dossier)
        # Une case rejoint le dossier par la page (« page:… ») ; une question, sous sa clé.
        return fields.get(f"page:{q['key']}") or fields[q["key"]]

    def test_bens_rule_ticks_the_box_and_the_dossier_says_which_rule(self) -> None:
        consent = by_key(resolve(attestation=rules()))[CONSENT]
        self.assertIs(consent["value"], True)
        self.assertEqual((consent["kind"], consent["class"]), ("attestation", "attestation"))
        self.assertEqual(
            (consent["source"], consent["confidence"], consent["flag"]),
            ("rule:data_processing", "high", None),
        )
        # Ce qui a été accepté en son nom se relit : le texte de la case, ses types, la règle.
        self.assertEqual(
            consent["attestation"],
            {"types": ["data_processing"], "rule": "check", "sense": "accept"},
        )
        self.assertIn("I consent to Pinterest collecting", consent["label"])
        self.assertNotIn("edited", consent)

    def test_each_real_box_follows_its_own_type(self) -> None:
        retain = self.one(box("gdpr_retention_consent_given", self.RETAIN), rules())
        self.assertEqual((retain["value"], retain["source"]), (True, "rule:data_retention"))
        # Un seul type repassé sur « me demander » : cette case-là est posée, les autres non.
        asked = self.one(
            box("gdpr_retention_consent_given", self.RETAIN),
            rules({**ALL_CHECK, "data_retention": "ask"}),
        )
        self.assertIsNot(asked["value"], True)
        self.assertEqual(
            (asked["flag"], asked["attestation"]),
            ("attestation", {"types": ["data_retention"], "ask": "no_rule"}),
        )

    def test_leave_applies_the_refusal_and_says_so(self) -> None:
        left = self.one(
            box("gdpr_retention_consent_given", self.RETAIN),
            rules({**ALL_CHECK, "data_retention": "leave"}),
        )
        self.assertIs(left["value"], False)
        self.assertEqual((left["source"], left["flag"]), ("rule:data_retention", None))
        self.assertEqual(
            left["attestation"], {"types": ["data_retention"], "rule": "leave", "sense": "accept"}
        )

    def test_the_agreement_not_the_gesture(self) -> None:
        inverse = self.one(
            box("no_news", "Tick this box if you do NOT want to receive our news", required=False),
            rules(),
        )
        self.assertIs(inverse["value"], False)
        self.assertEqual(
            inverse["attestation"], {"types": ["marketing"], "rule": "check", "sense": "refuse"}
        )

    def test_unknown_foreign_or_unclear_boxes_are_asked_even_with_every_rule(self) -> None:
        unknown = self.one(box("relocate", "I am willing to relocate to Zurich"), rules())
        self.assertIsNot(unknown["value"], True)
        self.assertEqual(unknown["attestation"], {"types": [], "ask": "unknown"})
        foreign = self.one(
            box("arb", "I certify the accuracy of my answers and I agree to binding arbitration"),
            rules(),
        )
        self.assertIsNot(foreign["value"], True)
        self.assertEqual(
            foreign["attestation"],
            {"types": ["truthfulness"], "ask": "foreign", "clause": "arbitrage"},
        )

    def test_a_marketing_box_that_is_not_required_is_still_a_consent_box(self) -> None:
        wish = (
            "Je souhaite recevoir des informations liées à des offres d'emplois de la part de "
            "Doctolib par email"
        )
        news = self.one(box("news", wish, required=False), rules())
        self.assertEqual(
            (news["kind"], news["value"], news["source"]), ("attestation", True, "rule:marketing")
        )
        # Sans règle : à la personne, et pas requise — jamais cochée.
        alone = self.one(box("news", wish, required=False))
        self.assertIsNot(alone["value"], True)

    def test_a_single_option_choice_is_a_box_that_looks_like_a_question(self) -> None:
        # Cloudflare : « Please review and acknowledge … Privacy Policy » · une seule option.
        ack = question(
            "question_1",
            "Please review and acknowledge Cloudflare's Candidate Privacy Policy.",
            type="multi_value_multi_select",
            widget="checkbox_group",
            options=["Acknowledge/Confirm"],
        )
        ticked = self.one(ack, rules())
        self.assertEqual(
            (ticked["kind"], ticked["value"], ticked["source"]),
            ("attestation", ["Acknowledge/Confirm"], "rule:privacy_notice"),
        )
        asked = self.one(ack, rules({}))
        self.assertIn(asked["value"], ("", [], None))

    def test_a_yes_no_question_or_a_declaration_with_several_options_is_not_a_box(self) -> None:
        # Oui / Non (« I certify… ») : un fait, que la mémoire des réponses retiendra (S2) —
        # jamais déduit d'une règle de type. Plusieurs options (sanctions) : pareil.
        certify = self.one(
            question("q_cert", "I certify that the information provided is true and correct."),
            rules(),
        )
        self.assertIn(certify["value"], ("", None, []))
        self.assertNotIn("attestation", certify)
        sanctions = question(
            "q_sanctions",
            "Please confirm whether any of the below applies to you "
            "(U.S. sanctions and export controls).",
            type="multi_value_multi_select",
            widget="checkbox_group",
            options=["Citizen of Cuba, Iran, North Korea, or Syria", "None of the above"],
        )
        declared = self.one(sanctions, rules())
        self.assertIn(declared["value"], ("", None, []))
        self.assertNotIn("attestation", declared)

    def test_what_the_person_ticked_or_unticked_herself_is_never_changed_by_a_rule(self) -> None:
        q = box("gdpr_retention_consent_given", self.RETAIN)
        first = resolve(page_only(q), schema=None, attestation=rules())
        mine = by_key(first)["page:gdpr_retention_consent_given"]
        self.assertIs(mine["value"], True)
        # Elle la décoche (panneau ou page) : la règle ne la recoche pas au relevé suivant.
        mine.update(value=False, edited=True, source="ben")
        again = self.one(q, rules(), previous=first)
        self.assertEqual((again["value"], again.get("edited")), (False, True))
        # Elle la coche elle-même alors que sa règle dit « laisser » : son geste reste.
        mine.update(value=True, edited=True, source="ben")
        kept = self.one(q, rules({**ALL_CHECK, "data_retention": "leave"}), previous=first)
        self.assertEqual((kept["value"], kept.get("edited")), (True, True))

    def test_a_rule_changed_since_the_last_survey_is_followed(self) -> None:
        q = box("gdpr_retention_consent_given", self.RETAIN)
        first = resolve(page_only(q), schema=None, attestation=rules())
        # Cochée par règle au premier relevé ; la règle repasse sur « me demander ».
        again = self.one(q, rules({**ALL_CHECK, "data_retention": "ask"}), previous=first)
        self.assertIsNot(again["value"], True)
        self.assertEqual(again["attestation"]["ask"], "no_rule")

    def test_a_wording_the_person_filed_is_followed(self) -> None:
        label = "Yes — keep me posted about Acme life"
        mine = {att.fingerprint(label): {"type": "marketing", "checked_means": "accept"}}
        self.assertIsNot(self.one(box("posted", label, required=False), rules())["value"], True)
        filed = self.one(box("posted", label, required=False), rules(wordings=mine))
        self.assertEqual((filed["value"], filed["source"]), (True, "rule:marketing"))


class EmployerHostedFormTests(unittest.TestCase):
    """Jane Street : son gabarit, sur son site. La page ne suit pas l'API — autres noms de
    champs, questions en plus (confirmation d'e-mail, mois de début) et en moins (langues)."""

    # Question de l'API → (contrôle de la page, pilote), lus dans le formulaire enregistré.
    TIED = {
        "first_name": ("first_name", "text"),
        "last_name": ("last_name", "text"),
        "email": ("email", "text"),
        "phone": ("phone_number", "phone_intl"),
        "question_36909384002": ("linkedin_profile", "text"),  # LinkedIn profile
        "question_36909386002": ("current_position", "text"),  # current employer
        "question_36909377002": ("student", "radio_group"),  # Are you currently a student?
        "question_36909378002": ("college", "dropdown_custom"),  # Enter your college/university
        "question_36909379002": ("major", "dropdown_custom"),  # Major/Field of study
        "question_36909382002": ("education_level", "chosen"),  # current education level
        "question_36909381002": ("ft_employment_start_year", "chosen"),  # year of full time start
        "question_36909383002": ("high_school_grad_year", "dropdown_custom"),
        "question_36909389002": ("university_email", "text"),  # University Email Address
        "question_38034075002": ("visitor_visa", "radio_group"),  # Visitor Visa
    }

    def test_each_question_the_profile_answers_finds_its_control(self) -> None:
        f = by_key(jane())
        for key, tied in self.TIED.items():
            with self.subTest(key=key):
                self.assertEqual((f[key].get("survey_key"), f[key].get("widget")), tied)
                self.assertNotIn(f[key]["value"], ("", None, []))
        # Le CV : relié à son champ de fichier (le document, lui, vient du profil de la personne).
        self.assertEqual((f["resume"]["survey_key"], f["resume"]["widget"]), ("resume", "file"))

    def test_what_the_profile_cannot_answer_is_tied_too_and_left_empty(self) -> None:
        f = by_key(jane())
        for key, control in {
            "question_36909373002": "source",  # How did you hear about us?
            "question_36909375002": "interviewed",
            "question_38034068002": "recruiting_timelines",
            "question_38385317002": "secondary_major",
        }.items():
            with self.subTest(key=key):
                self.assertEqual(f[key]["survey_key"], control)
                self.assertIn(f[key]["value"], ("", None, []))

    def test_the_email_is_written_with_its_confirmation(self) -> None:
        f = by_key(jane())
        self.assertEqual(f["email"]["mirrors"], ["email_confirmation"])
        # La confirmation n'est pas une question à part : rien à demander à la personne.
        self.assertNotIn("page:email_confirmation", f)
        self.assertNotIn("email_confirmation", [x.get("survey_key") for x in f.values()])
        # Un formulaire sans confirmation : rien à répéter.
        self.assertNotIn("mirrors", by_key(resolve())["email"])

    def test_the_phone_is_one_question_with_its_country_code(self) -> None:
        f = by_key(jane())
        self.assertEqual(f["phone"]["value"], "+41 21 555 01 02")
        self.assertNotIn("page:phone_country_code", f)
        self.assertNotIn("page:phone_number", f)

    def test_free_text_for_the_api_but_a_list_on_the_page_carries_the_profile_aliases(self) -> None:
        # L'API dit « texte libre » ; la page, une liste de 2 958 écoles (trop longue pour le
        # relevé) : le pilote y cherche l'école ET ses alias du profil, jamais une voisine.
        school = by_key(jane())["question_36909378002"]
        self.assertEqual(school["value"], "EPFL")
        self.assertEqual(school["hints"], {"variants": SCHOOL_ALIASES})
        # Texte libre des deux côtés : la valeur du profil telle quelle, sans alias.
        self.assertNotIn("hints", by_key(jane())["question_36909386002"])

    def test_the_folded_student_block_is_tied_but_not_required_until_revealed(self) -> None:
        folded, shown = by_key(jane(JANE_FOLDED)), by_key(jane())
        for key in ("question_36909378002", "question_36909379002", "question_36909382002"):
            with self.subTest(key=key):
                self.assertEqual(folded[key]["survey_key"], self.TIED[key][0])
                self.assertEqual((folded[key]["required"], shown[key]["required"]), (False, True))
        # Le mois de début n'existe que sur la page, dans le bloc : demandé une fois révélé.
        self.assertNotIn("page:ft_employment_start_month", folded)
        self.assertEqual(shown["page:ft_employment_start_month"]["widget"], "chosen")

    def test_when_the_page_asks_another_fact_than_the_api_the_page_is_answered(self) -> None:
        # L'API : « What year did you graduate high school? ». La page, une fois le bloc
        # étudiant ouvert, pose sur ce contrôle « What year did you begin your undergraduate
        # degree? » : c'est à la question LUE par la personne qu'on répond, et jamais « sûr ».
        ada = {**ADA, "education": {**ADA["education"], "start_year": 2025}}
        year = by_key(jane(profile=ada))["question_36909383002"]
        self.assertEqual(year["survey_key"], "high_school_grad_year")
        self.assertEqual(year["value"], "2025")
        self.assertEqual(year["source"], "profile:education.start_year")
        self.assertNotEqual(year["confidence"], "high")
        self.assertIn("begin your undergraduate", year["label"])
        # Bloc replié : la page ne pose pas encore la question — la réponse de l'API tient.
        folded = by_key(jane(JANE_FOLDED, profile=ada))["question_36909383002"]
        self.assertEqual(
            (folded["value"], folded["source"]), ("2024", "profile:education.high_school_year")
        )

    def test_a_value_of_the_person_stands_even_when_the_page_asks_another_fact(self) -> None:
        ada = {**ADA, "education": {**ADA["education"], "start_year": 2025}}
        mine = jane(profile=ada)
        for f in mine["fields"]:
            if f["key"] == "question_36909383002":
                f.update(value="2023", edited=True)
        again = by_key(jane(profile=ada, previous=mine))["question_36909383002"]
        self.assertEqual(again["value"], "2023")

    def test_what_stays_with_the_person(self) -> None:
        f = by_key(jane())
        # Pronoms : de fausses cases, aucun pilote — relié, jamais écrit.
        self.assertEqual(
            (f["question_36909376002"]["survey_key"], f["question_36909376002"]["widget"]),
            ("pronouns", "unknown"),
        )
        # « I don't have a school email » : une case, ni requise ni consentement, jamais cochée.
        box = f["page:no-university-email"]
        self.assertEqual((box["type"], box["required"]), ("checkbox", False))
        self.assertNotEqual(box["kind"], "attestation")
        for x in f.values():
            self.assertIsNot(x["value"], True)
        # « Languages Spoken » : dans l'API, pas sur la page — aucun contrôle à écrire.
        self.assertNotIn("survey_key", f.get("question_36909387002", {}))

    def test_the_tab_of_the_employer_is_the_form_of_the_dossier(self) -> None:
        # L'adresse de l'employeur ne porte pas de board : le worker la compare par le numéro.
        offer = {"source": "ats:greenhouse:janestreet", "url": None}
        dossier = jane()
        form = copilot_worker._form_of(offer, dossier, JANE_URL)
        self.assertEqual(
            (form.provider, form.board, form.job_id), ("greenhouse", "janestreet", "8589868002")
        )
        with self.assertRaises(copilot_worker.TaskError) as caught:
            copilot_worker._form_of(offer, dossier, JANE_URL.replace("8589868002", "111"))
        self.assertEqual(caught.exception.code, "form_mismatch")


class HonestyTests(unittest.TestCase):
    """Un test par règle non négociable qui se joue dans le cerveau (spec § 14.4)."""

    def test_consent_boxes_are_never_ticked(self) -> None:
        dossier = resolve()
        boxes = [f for f in dossier["fields"] if f["kind"] == "attestation"]
        self.assertTrue(boxes)
        for box in boxes:
            self.assertIsNot(box["value"], True)

    def test_no_written_rule_no_tick_whoever_the_account(self) -> None:
        # Aucune règle (tout autre compte que Ben), ou la table vide : jamais une case cochée.
        for given in (None, {}, rules({}), rules({"data_processing": "ask"})):
            with self.subTest(given=given):
                consent = by_key(resolve(attestation=given))[CONSENT]
                self.assertIsNot(consent["value"], True)
                self.assertEqual(consent["flag"], "attestation")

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

    def test_grades_coursework_and_availability_limit_are_ordinary_profile_facts(self) -> None:
        # Le vrai profil de Ben les porte (constaté le 09/10 : le worker le refusait). Ce sont
        # des faits que les formulaires demandent, pas ce que la liste blanche doit tenir dehors.
        richer = {
            **PROFILE,
            "education": {
                **PROFILE.get("education", {}),
                "gpa": "5.4 / 6",
                "coursework": ["Algorithms", "Probability"],
            },
            "availability": {**PROFILE.get("availability", {}), "max_full_time_months": 6},
        }
        self.assertIs(prof.closed_profile(richer), richer)
        # La liste reste fermée : une clé voisine, hors structure documentée, est refusée.
        for path, intruder in (
            ("education.ranking", {**richer, "education": {**richer["education"], "ranking": 3}}),
            (
                "availability.notice",
                {**richer, "availability": {**richer["availability"], "notice": 1}},
            ),
        ):
            with self.subTest(path=path), self.assertRaises(prof.ProfileNotAllowed) as caught:
                prof.closed_profile(intruder)
            self.assertIn(path, str(caught.exception))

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
