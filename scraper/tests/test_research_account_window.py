"""Programmes de recherche et notation d'un compte (`account_score.fetch_unread`) : un
programme est PERMANENT au catalogue (vu une fois, relu chaque jour), il reste dans la fenêtre
de lecture de l'IA quel que soit l'âge de son premier passage — un compte inscrit trois mois
après le registre voit quand même ses programmes notés."""

from __future__ import annotations

from datetime import date

import account_score
from tests.fakes import FakeDb

TODAY = date(2026, 10, 26)


def row(id_: str, kind: str, scraped_at: str) -> dict:
    return {
        "id": id_,
        "title": "t",
        "company": "c",
        "location": "",
        "kind": kind,
        "space": "program" if kind == "research_program" else "internship",
        "scraped_at": scraped_at,
        "deadline": None,
        "score_version": None,
        "signals": None,
        "duplicate_of": None,
    }


def test_un_programme_ancien_reste_a_lire_une_vieille_offre_non() -> None:
    db = FakeDb(
        {
            "my_opportunity": [
                row("old-stage", "internship", "2026-06-01T06:00:00+00:00"),
                row("ssrf", "research_program", "2026-06-01T06:00:00+00:00"),
                row("new-stage", "internship", "2026-10-20T06:00:00+00:00"),
            ]
        }
    )
    ids = sorted(r["id"] for r in account_score.fetch_unread(db, set(), TODAY))
    assert ids == ["new-stage", "ssrf"]


def test_une_demande_a_un_labo_n_est_jamais_notee() -> None:
    """Décision de Ben (27/10) : une demande à un labo (offre privée `lab_request`, sans annonce)
    n'est pas notée par l'IA — elle n'entre jamais dans la lecture d'un compte."""
    db = FakeDb(
        {
            "my_opportunity": [
                row("stage", "internship", "2026-10-20T06:00:00+00:00"),
                row("labo", "lab_request", "2026-10-25T06:00:00+00:00"),
            ]
        }
    )
    assert [r["id"] for r in account_score.fetch_unread(db, set(), TODAY)] == ["stage"]
