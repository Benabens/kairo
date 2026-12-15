"""Filet déterministe de `restricted_group` : une phrase de la page qui RÉSERVE le programme à
un public (genre, minorité, première génération) est citée par le code même si le modèle l'a
oubliée. Une phrase qui encourage ou accueille tout le monde n'est PAS une restriction."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

import research_read as rr

TODAY = date(2026, 12, 15)
FIXTURES = Path(__file__).parent / "fixtures" / "research"


def groups_in(page: str, obj: dict | None = None) -> list[str]:
    reading = rr.validate(obj or {}, page, today=TODAY, institutions={}, groups={})
    return [c.quote for c in reading.conditions if c.kind == "restricted_group"]


@pytest.mark.parametrize(
    "sentence",
    [
        "We encourage women to apply.",
        "Applications are open to women and men.",
        "The programme is open regardless of gender.",
        "All genders are welcome to apply.",
        "We welcome applications from women and underrepresented groups.",
        "Women remain underrepresented across many scientific research disciplines.",
        "Open to all students: étudiants et étudiantes sont les bienvenus.",
        "Applicants may be male or female.",
        "Le programme est ouvert aux étudiantes et étudiants de bachelor.",
        "Les étudiantes et les étudiants de 3e année peuvent postuler.",
        "Il s'adresse aux étudiantes ou étudiants de l'EPFL.",
        "Les chercheuses et chercheurs du laboratoire encadrent le projet.",
        "Ouvert aux étudiant·e·s et aux étudiant-es de master.",
    ],
)
def test_une_phrase_qui_encourage_ou_accueille_tout_le_monde_n_ajoute_rien(sentence: str) -> None:
    page = f"Summer programme\n{sentence}\nOpen to all students at any university."
    assert groups_in(page) == []


@pytest.mark.parametrize(
    "sentence",
    [
        "This programme is open to women only.",
        "Applicants must be female undergraduate students.",
        "The fellowship is reserved for first-generation college students.",
        "Open to underrepresented minority students.",
        "Ce programme est réservé aux étudiantes de bachelor.",
        "Ouvert uniquement aux femmes inscrites en master.",
    ],
)
def test_une_phrase_qui_reserve_le_programme_est_citee_telle_quelle(sentence: str) -> None:
    page = f"Summer programme\nIntro text here.\n{sentence}\nDeadline in January."
    assert groups_in(page) == [sentence]


def test_une_phrase_trop_longue_est_citee_par_sa_proposition_seulement() -> None:
    clause = "the programme is open to women only"
    filler = ", ".join(
        f"the committee reviews item number {i} of the long dossier" for i in range(12)
    )
    page = f"Summer programme\nAfter a long process, {filler}, {clause}, and then we proceed."
    quotes = groups_in(page)
    assert len(quotes) == 1 and len(quotes[0]) <= rr.QUOTE_MAX
    assert "women only" in quotes[0] and quotes[0] in page


def test_la_vraie_page_laidlaw_n_a_aucun_public_reserve() -> None:
    page = (FIXTURES / "laidlaw_epfl_eligibility.txt").read_text(encoding="utf-8")
    assert groups_in(page) == []
