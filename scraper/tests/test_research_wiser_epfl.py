"""WISER (EPFL) : le VRAI texte des pages officielles (`tests/fixtures/research/
wiser_epfl_eligibility.txt`, passé par `page_text`, 15/12/2026) → une lecture simulée du modèle
(citations seulement) → `research_read.validate` → l'éligibilité.

La page réserve le programme aux étudiantes (« female Bachelor’s students »). Kairo ne connaît
pas le genre d'un compte et n'en demande pas : la condition `restricted_group` est citée, lue,
et TOUJOURS « à vérifier » — jamais « éligible » à elle seule, jamais cachée.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

import research_read as rr
from scoring import eligibility as el

PAGE = (Path(__file__).parent / "fixtures" / "research" / "wiser_epfl_eligibility.txt").read_text(
    encoding="utf-8"
)
TODAY = date(2026, 12, 15)
INSTITUTIONS = {
    "epfl": el.Institution("epfl", ("EPFL", "École polytechnique fédérale de Lausanne"), "CH"),
    "mit": el.Institution("mit", ("MIT", "Massachusetts Institute of Technology"), "US"),
}

FEMALE = "Be 2nd or 3rd year female Bachelor’s students at the time of application"
HOME = "Hold regular student status at EPFL"
MODEL = {
    "deadline": {"quote": None},
    "conditions": [
        {"kind": "home_institution", "quote": HOME, "names": ["EPFL"]},
        {"kind": "study_year", "quote": FEMALE, "names": []},
        {"kind": "restricted_group", "quote": FEMALE, "names": []},
    ],
}


def read(obj: dict = MODEL) -> rr.Reading:
    return rr.validate(obj, PAGE, today=TODAY, institutions=INSTITUTIONS, groups={})


def conditions(reading: rr.Reading) -> list[el.Condition]:
    return rr.conditions_of(reading.requirements(text_hash="h", read_at="2026-12-15"))


def account(**overrides) -> el.Applicant:
    row = {
        "school": "EPFL",
        "school_country": "CH",
        "citizenships": ["FR"],
        "work_countries": ["CH", "EU"],
        "study_level": "bsc",
        "study_year": 2,
        **overrides,
    }
    return el.Applicant.from_profile(row, INSTITUTIONS)


def test_les_citations_du_modele_se_retrouvent_dans_la_vraie_page() -> None:
    reading = read()
    assert reading.dropped == []
    assert [c.kind for c in reading.conditions] == [
        "home_institution",
        "study_year",
        "restricted_group",
    ]


def test_la_condition_de_public_garde_sa_phrase_citee() -> None:
    group = read().conditions[-1]
    assert group.kind == "restricted_group" and group.quote == FEMALE and group.readable


def test_un_compte_epfl_de_2e_annee_est_a_verifier_jamais_eligible() -> None:
    verdict = el.judge(conditions(read()), account())
    assert verdict.status == el.A_VERIFIER
    assert verdict.fit_verdict == "a_risque"
    gap = next(g for g in verdict.gaps if g["categorie"] == "public")
    assert gap["citation"] == FEMALE and gap["statut"] == "partiel"
    assert "à vérifier" in gap["note"]
    # Ni genre dans le profil, ni genre dans la note : Kairo ne devine pas.
    assert "femme" not in gap["note"].lower() and "étudiante" not in gap["note"].lower()


def test_un_compte_d_une_autre_ecole_est_non_eligible_et_visible() -> None:
    verdict = el.judge(conditions(read()), account(school="MIT", school_country="US"))
    assert verdict.status == el.NON_ELIGIBLE
    assert verdict.fit_verdict == "hors_cible"


def test_un_compte_epfl_de_1re_annee_est_non_eligible() -> None:
    assert el.judge(conditions(read()), account(study_year=1)).status == el.NON_ELIGIBLE


def test_le_public_restreint_ne_rend_jamais_eligible_a_lui_seul() -> None:
    alone = [c for c in conditions(read()) if c.kind == "restricted_group"]
    verdict = el.judge(alone, account())
    assert verdict.status == el.A_VERIFIER


def test_un_genre_inconnu_reste_jete() -> None:
    obj = {"conditions": [{"kind": "gender", "quote": FEMALE, "names": []}]}
    reading = read(obj)
    assert reading.conditions == []
    assert any("genre inconnu" in d for d in reading.dropped)


def test_une_citation_absente_de_la_page_est_jetee() -> None:
    obj = {"conditions": [{"kind": "restricted_group", "quote": "Women only.", "names": []}]}
    reading = read(obj)
    assert reading.conditions == []


def test_le_registre_allume_wiser_sur_la_page_officielle() -> None:
    from sources.research import load_registry

    wiser = {p.id: p for p in load_registry().programmes}["epfl-wiser"]
    assert wiser.institution == "epfl" and wiser.enabled
    assert any(p.endswith("/wiser/eligibility-criteria-and-application/") for p in wiser.pages)


def test_le_kind_est_dans_le_prompt_et_le_schema_de_lecture() -> None:
    import research_programs as rp

    assert "restricted_group" in rp.PROMPT
    assert (
        "restricted_group"
        in rp.SCHEMA["properties"]["conditions"]["items"]["properties"]["kind"]["enum"]
    )
