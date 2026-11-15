"""Tests de `apply_policy.py` (migration 199) — sans réseau ni base.

Les phrases sont celles du catalogue et des pages officielles relevées le 04/11/2026 ; une page
est une réponse ENREGISTRÉE (texte), jamais une requête. Le modèle est une fonction qui rend un
JSON : c'est le code qui décide ce qui est gardé.
"""

from __future__ import annotations

import pytest

import apply_policy as ap
from scoring import top_firms

OPTIVER_TEST = (
    "If you have completed an online assessment or interviewed for a quantitative graduate or "
    "internship role at any Optiver location in the past 8 months, please note that you are not "
    "yet eligible to reapply."
)
FIGMA = (
    "Candidates may not reapply to the same role while an application is active or within 90 "
    "days of receiving a rejection."
)
IMC_SEASON = (
    "If you have already applied for this position during the current recruitment season and "
    "were not selected, you may reapply when the next recruitment season begins in September 2027."
)
IMC_TRADING = (
    "Please note: If you have already applied for a Trading position during the current "
    "recruitment season and were not selected, you may reapply when the next recruitment season "
    "begins in Summer 2027."
)
MAVEN = "We accept one application per candidate, per recruitment cycle."
ANTHROPIC = (
    "You are also welcome to reapply as you gain more experience, but we suggest only reapplying "
    "once per year."
)
MILLENNIUM = (
    "If you are interested in more than one business or office location, you may submit a "
    "maximum of 2 applications."
)
IMC_FORM = "Have you applied to this role or another role @IMC within the last 12-18 months?"
CTC_CYCLE = "You may submit one application per position during the recruiting cycle."
VONTOBEL_TWO = "You may submit a maximum of two applications across all internship positions."


@pytest.mark.parametrize(
    ("wait", "quote", "expected"),
    [
        ("P8M", OPTIVER_TEST, {"rule": "after_test", "cooldown": "P8M", "scope": "family"}),
        ("P90D", FIGMA, {"rule": "after_rejection", "cooldown": "P90D", "scope": "post"}),
        (
            None,
            IMC_SEASON,
            {"rule": "after_rejection", "reapply_on": "2027-09-01", "scope": "post"},
        ),
        (
            None,
            IMC_TRADING,
            {"rule": "after_rejection", "reapply_on": "2027-06-01", "scope": "family"},
        ),
        (None, MAVEN, {"rule": "limit", "max_applications": 1, "period": "cycle", "scope": "firm"}),
        (
            None,
            "You may submit one application per role each year.",
            {"rule": "limit", "max_applications": 1, "period": "P1Y", "scope": "post"},
        ),
        (None, ANTHROPIC, None),  # une recommandation n'est pas une règle
        ("P6M", "We suggest waiting 6 months before you reapply.", None),
    ],
)
def test_les_phrases_du_catalogue_se_rangent_en_regles(wait, quote, expected):
    assert ap.classify_reapply(wait, quote) == expected


def test_annonce_et_questions_du_formulaire_donnent_des_regles_citees():
    imc = ap.rules_in_texts(
        ["You may submit one application per role each year.", IMC_SEASON, IMC_FORM]
    )
    assert [(r["rule"], r.get("period"), r["scope"], r["quote"]) for r in imc] == [
        ("limit", "P1Y", "post", "You may submit one application per role each year."),
        ("after_rejection", None, "post", IMC_SEASON),
    ]
    assert ap.rules_in_texts([CTC_CYCLE]) == [
        {
            "rule": "limit",
            "max_applications": 1,
            "period": "cycle",
            "scope": "post",
            "quote": CTC_CYCLE,
        }
    ]
    assert ap.rules_in_texts([VONTOBEL_TWO]) == [
        {
            "rule": "limit",
            "max_applications": 2,
            "period": None,
            "scope": "firm",
            "quote": VONTOBEL_TWO,
        }
    ]
    # Une question seule signale un historique, elle n'énonce aucune interdiction ni plafond.
    assert ap.rules_in_texts([IMC_FORM]) == []


def test_formulaire_greenhouse_reutilise_les_questions_du_copilote():
    schema = {
        "questions": [
            {
                "label": CTC_CYCLE,
                "required": True,
                "fields": [{"name": "question_1", "type": "input_text"}],
            },
            {
                "label": "VIDEO PROMPTS - URL",
                "required": True,
                "fields": [{"name": "question_2", "type": "input_text"}],
            },
        ]
    }
    facts = ap.form_facts(schema)
    assert facts["questions"] == [CTC_CYCLE, "VIDEO PROMPTS - URL"]
    assert facts["flags"] == ["video_required"]
    assert facts["rules"] == [
        {
            "rule": "limit",
            "max_applications": 1,
            "period": "cycle",
            "scope": "post",
            "quote": CTC_CYCLE,
        }
    ]


def test_un_plafond_d_annonce_vaut_pour_la_firme_sauf_meme_poste():
    assert ap.classify_limit(2, MILLENNIUM) == {
        "rule": "limit",
        "max_applications": 2,
        "scope": "firm",
    }
    assert ap.classify_limit(1, "We do not allow multiple applications.")["scope"] == "firm"
    assert ap.classify_limit(1, "Only one application to this position.")["scope"] == "post"
    assert ap.classify_limit(0, MILLENNIUM) is None


@pytest.mark.parametrize(
    ("when", "day"),
    [
        ("2027", "2027-01-01"),
        ("September 2027", "2027-09-01"),
        ("summer 2027", "2027-06-01"),
        ("Fall 2026", "2026-09-01"),
        (None, None),
        ("soon", None),
    ],
)
def test_la_saison_suivante_est_le_premier_jour_que_la_phrase_permet(when, day):
    assert ap.season_start(when) == day


def test_les_regles_des_annonces_une_par_phrase_l_annonce_la_plus_recente():
    rows = [
        {
            "id": "a",
            "company": "Millennium",
            "url": "https://mlp.eightfold.ai/careers/job/1",
            "apply_limit": 2,
            "apply_limit_quote": MILLENNIUM,
            "scraped_at": "2026-10-01",
        },
        {
            "id": "b",
            "company": "Millennium",
            "url": "https://mlp.eightfold.ai/careers/job/2",
            "apply_limit": 2,
            "apply_limit_quote": MILLENNIUM,
            "scraped_at": "2026-10-20",
        },
        {
            "id": "c",
            "company": "Anthropic",
            "url": "https://job-boards.greenhouse.io/anthropic/jobs/1",
            "reapply_quote": ANTHROPIC,
            "scraped_at": "2026-10-20",
        },
        {
            "id": "d",
            "company": "Figma",
            "url": "http://figma.com/jobs/1",
            "reapply_wait": "P90D",
            "reapply_quote": FIGMA,
            "scraped_at": "2026-10-20",
        },  # adresse non https : pas une source
    ]
    rules = ap.posting_rules(rows)
    assert [(r.firm_name, r.rule, r.opportunity_id, r.verified) for r in rules] == [
        ("Millennium", "limit", "b", True)
    ]


def test_les_noms_d_une_meme_firme_viennent_du_catalogue_et_des_decisions_ecrites():
    rows = ap.alias_rows(top_firms.load(), ap.load_registry())
    by_alias = {r["alias"]: r for r in rows}
    assert by_alias["JPMorgan Chase & Co."]["firm_name"] == "JPMorgan"
    assert by_alias["J.P. Morgan"]["firm_name"] == "JPMorgan"
    assert by_alias["HRT"]["firm_name"] == "Hudson River Trading"
    assert by_alias["Akuna"]["firm_name"] == "Akuna Capital"
    assert by_alias["Amazon.com"]["firm_name"] == "Amazon"
    # Citadel et Citadel Securities : réunies par décision (réversible), dite comme telle.
    assert by_alias["Citadel Securities"] == {
        "alias": "Citadel Securities",
        "firm_name": "Citadel",
        "source": "decision",
    }
    assert by_alias["TikTok"]["firm_name"] == "ByteDance"
    # Un nom n'appartient qu'à une firme.
    assert len({top_firms.name_key(r["alias"]) for r in rows}) == len(rows)


def test_le_registre_n_ecrit_que_les_phrases_retrouvees_sur_leur_page():
    rules = ap.registry_rules(ap.load_registry())
    assert rules and all(
        r.source_kind == "careers" and r.source_url.startswith("https://") for r in rules
    )
    # Une page par adresse, avec toutes ses phrases (casse et espaces changés : la forme repliée).
    pages: dict[str, str] = {}
    for r in rules:
        pages[r.source_url] = (
            pages.get(r.source_url, "Header. ") + r.source_quote.replace(" ", "  ").upper() + " "
        )
    pages = {url: text + " Footer." * 40 for url, text in pages.items()}
    pages[rules[0].source_url] = "Cette page a changé. " * 30
    checked, why = ap.verify(rules, lambda url: (pages[url], ""))
    assert [r.verified for r in checked] == [r.source_url != rules[0].source_url for r in rules]
    assert any("phrase absente" in reason for reason in why.values())
    blocked, why = ap.verify(rules[:1], lambda url: (None, "challenge : défi anti-robot"))
    assert not blocked[0].verified and "défi" in next(iter(why.values()))


PAGE = (
    "Careers FAQ. Can I apply to more than one role? You can apply to up to three jobs within a "
    "rolling 30 day window. How long should I wait? You must wait 90 days before re-applying for "
    "the same job. We recommend applying to the role that fits you best."
)


def test_le_modele_cite_le_code_garde_seulement_ce_qui_se_verifie():
    answer = {
        "rules": [
            {
                "rule": "limit",
                "max": 3,
                "period": "P30D",
                "cooldown": None,
                "scope": "firm",
                "quote": "You can apply to up to three jobs within a rolling 30 day window.",
            },
            {
                "rule": "after_application",
                "max": None,
                "period": None,
                "cooldown": "P90D",
                "scope": "post",
                "quote": "You must wait 90 days before re-applying for the same job.",
            },
            # inventée : absente de la page
            {
                "rule": "limit",
                "max": 1,
                "period": None,
                "cooldown": None,
                "scope": "firm",
                "quote": "Only one application per candidate.",
            },
            # le nombre n'est pas celui de la phrase
            {
                "rule": "limit",
                "max": 5,
                "period": "P30D",
                "cooldown": None,
                "scope": "firm",
                "quote": "You can apply to up to three jobs within a rolling 30 day window.",
            },
            # la durée n'est pas dans la phrase
            {
                "rule": "after_application",
                "max": None,
                "period": None,
                "cooldown": "P6M",
                "scope": "post",
                "quote": "You must wait 90 days before re-applying for the same job.",
            },
            # une recommandation
            {
                "rule": "limit",
                "max": 1,
                "period": None,
                "cooldown": None,
                "scope": "firm",
                "quote": "We recommend applying to the role that fits you best.",
            },
        ]
    }
    reading = ap.validate(
        answer, PAGE, firm="Google", url="https://support.google.com/x", kind="careers"
    )
    assert [(r.rule, r.max_applications, r.period, r.cooldown, r.scope) for r in reading.rules] == [
        ("limit", 3, "P30D", None, "firm"),
        ("after_application", None, None, "P90D", "post"),
    ]
    assert all(r.verified for r in reading.rules)
    assert len(reading.dropped) == 4


def test_une_regle_mal_formee_n_est_jamais_envoyee():
    good = ap.Rule(
        firm_name="X",
        rule="limit",
        source_quote="Only one application.",
        source_url="https://x.com/faq",
        source_kind="careers",
        max_applications=1,
    )
    assert ap._valid(good)
    for bad in (
        {"max_applications": None},
        {"max_applications": 11},
        {"source_url": "http://x.com/faq"},
        {"period": "per year"},
        {"rule": "after_test"},  # sans délai
        {"source_quote": "x"},
    ):
        assert not ap._valid(ap.Rule(**{**good.row(), **bad})), bad
