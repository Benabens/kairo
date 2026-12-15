"""Laidlaw Scholars (EPFL) : le VRAI texte de la page officielle d'éligibilité et de candidature
(`tests/fixtures/research/laidlaw_epfl_eligibility.txt`, passé par `page_text`, 15/12/2026)
→ une lecture simulée du modèle (citations seulement) → `research_read.validate` → l'éligibilité.

La page écrit « February 20th, 2026 » alors que le programme commence en mai 2027 et que la
candidature est « now open » en décembre 2026 : une faute de l'établissement. Le code ne
devine jamais une année : tant que la page dit 2026 il garde la date comme PASSÉE (aucune date
limite posée, la phrase reste citée) ; quand la page sera corrigée en 2027, la date se lit.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

import research_read as rr
from scoring import eligibility as el

PAGE = (Path(__file__).parent / "fixtures" / "research" / "laidlaw_epfl_eligibility.txt").read_text(
    encoding="utf-8"
)
TODAY = date(2026, 12, 15)
INSTITUTIONS = {
    "epfl": el.Institution("epfl", ("EPFL", "École polytechnique fédérale de Lausanne"), "CH"),
    "mit": el.Institution("mit", ("MIT", "Massachusetts Institute of Technology"), "US"),
}

HOME = (
    "The Laidlaw Program is open to regular students at EPFL who show strong leadership "
    "potential and interest in community engagement."
)
YEARS = "Be in the 1st or 2nd year of a Bachelor’s program at the time of registration"
DEADLINE = "The application deadline is on February 20th, 2026 at 23h59 (GMT+1)."
MODEL = {
    "deadline": {"quote": DEADLINE},
    "conditions": [
        {"kind": "home_institution", "quote": HOME, "names": ["EPFL"]},
        {"kind": "study_year", "quote": YEARS, "names": []},
    ],
}


def read(page: str = PAGE, obj: dict = MODEL) -> rr.Reading:
    return rr.validate(obj, page, today=TODAY, institutions=INSTITUTIONS, groups={})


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
    assert [c.kind for c in reading.conditions] == ["home_institution", "study_year"]


def test_la_page_dit_2026_la_date_reste_passee_et_aucune_annee_n_est_devinee() -> None:
    reading = read()
    assert reading.deadline is None
    assert reading.facts["deadline"] == {"date": None, "quote": DEADLINE, "past": "2026-02-20"}


def test_une_page_corrigee_en_2027_donne_la_date_limite_du_20_fevrier() -> None:
    fixed = PAGE.replace("February 20th, 2026", "February 20th, 2027")
    reading = read(fixed, {**MODEL, "deadline": {"quote": DEADLINE.replace("2026", "2027")}})
    assert reading.deadline == "2027-02-20"


def test_reserve_aux_etudiants_epfl_de_1re_et_2e_annee() -> None:
    home, years = read().conditions
    assert home.institutions == ("epfl",) and home.readable
    assert (years.year_min, years.year_max) == (1, 2) and years.readable


def test_un_compte_epfl_de_2e_annee_est_eligible() -> None:
    verdict = el.judge(conditions(read()), account())
    assert verdict.status == el.ELIGIBLE


def test_un_compte_d_une_autre_ecole_est_non_eligible_jamais_cache() -> None:
    verdict = el.judge(conditions(read()), account(school="MIT", school_country="US", study_year=2))
    assert verdict.status == el.NON_ELIGIBLE
    assert verdict.fit_verdict == "hors_cible"
    gap = next(g for g in verdict.gaps if g["categorie"] == "etablissement")
    assert gap["citation"] == HOME and gap["statut"] == "manquant"


def test_un_compte_epfl_de_3e_annee_est_non_eligible() -> None:
    verdict = el.judge(conditions(read()), account(study_year=3))
    assert verdict.status == el.NON_ELIGIBLE


def test_le_registre_porte_les_programmes_epfl_de_la_page_officielle() -> None:
    from sources.research import load_registry

    by_id = {p.id: p for p in load_registry().programmes}
    laidlaw = by_id["epfl-laidlaw-scholars"]
    assert laidlaw.institution == "epfl" and laidlaw.enabled
    assert laidlaw.url.startswith(
        "https://www.epfl.ch/education/bachelor/enhanced-learning-programs/"
    )
    assert any(p.endswith("/eligibility-criteria-and-application/") for p in laidlaw.pages)
    lab = by_id["epfl-summer-in-the-lab"]
    assert lab.institution == "epfl" and lab.enabled
    # WISER : réservé aux étudiantes — Kairo n'a aucune condition « genre » : un compte
    # masculin y verrait « éligible ». Éteint, avec sa raison, tant que ça ne se dit pas.
    wiser = by_id["epfl-wiser"]
    assert wiser.institution == "epfl" and not wiser.enabled
