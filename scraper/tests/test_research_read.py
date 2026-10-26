"""Lecture d'une page de programme de recherche (`research_read.py`) : le modèle CITE, le code
vérifie la citation mot pour mot dans la page et en tire lui-même les valeurs — date limite,
dates du programme, financement, conditions d'éligibilité (pays, années, niveaux,
établissements). Une citation introuvable est jetée ; une valeur que le code ne lit pas reste
vide, la phrase gardée « à vérifier »."""

from __future__ import annotations

from datetime import date

import research_read as rr
from scoring import eligibility as el

TODAY = date(2026, 10, 26)
INSTITUTIONS = {
    "epfl": el.Institution("epfl", ("EPFL", "École polytechnique fédérale de Lausanne"), "CH"),
    "mit": el.Institution("mit", ("MIT", "Massachusetts Institute of Technology"), "US"),
}
PAGE = """
Summer Research Fellowship 2027
The fellowship is open to students from all universities worldwide.
Applications open on 1 November 2026 and close on 15 January 2027 (23:59 CET).
The programme runs from June 15 to August 21, 2027 and lasts 10 weeks.
Fellows receive a monthly stipend of CHF 1,800 to cover living costs.
Applicants must be U.S. citizens or permanent residents.
Students in their second or third year of a bachelor's degree are eligible.
Graduate students are not eligible.
EPFL students are not eligible for this program.
Two letters of recommendation are required.
"""


def read(obj: dict, page: str = PAGE, groups: dict | None = None) -> rr.Reading:
    return rr.validate(obj, page, today=TODAY, institutions=INSTITUTIONS, groups=groups or {})


def cond(kind: str, quote: str, names: list[str] | None = None) -> dict:
    return {"kind": kind, "quote": quote, "names": names or []}


def test_la_date_limite_est_lue_par_le_code_dans_la_citation() -> None:
    quote = "Applications open on 1 November 2026 and close on 15 January 2027"
    reading = read({"deadline": {"quote": quote}})
    assert reading.deadline == "2027-01-15"  # la date qui suit « close », pas l'ouverture
    assert reading.facts["deadline"] == {"date": "2027-01-15", "quote": quote}


def test_une_citation_introuvable_est_jetee() -> None:
    reading = read({"deadline": {"quote": "Applications close on 1 February 2027"}})
    assert reading.deadline is None
    assert reading.facts["deadline"] is None
    assert reading.dropped == ["deadline : citation introuvable dans la page"]


def test_une_date_sans_annee_ou_passee_n_est_pas_une_date_limite() -> None:
    page = "Deadline: March 1. Last year's deadline was 1 February 2026."
    no_year = read({"deadline": {"quote": "Deadline: March 1"}}, page)
    assert no_year.deadline is None
    assert no_year.facts["deadline"] == {"date": None, "quote": "Deadline: March 1"}
    past = read({"deadline": {"quote": "Last year's deadline was 1 February 2026"}}, page)
    assert past.deadline is None
    assert past.facts["deadline"]["past"] == "2026-02-01"


def test_les_dates_du_programme_et_sa_duree() -> None:
    quote = "The programme runs from June 15 to August 21, 2027 and lasts 10 weeks"
    reading = read({"period": {"quote": quote}})
    assert (reading.starts_at, reading.ends_at) == ("2027-06-15", "2027-08-21")
    assert reading.facts["period"]["weeks"] == 10


def test_le_financement_doit_se_lire_dans_sa_citation() -> None:
    quote = "Fellows receive a monthly stipend of CHF 1,800 to cover living costs"
    assert read({"funding": {"value": "stipend", "quote": quote}}).facts["funding"] == {
        "value": "stipend",
        "quote": quote,
    }
    # « non payé » avec une phrase qui parle d'une allocation : le code refuse la lecture.
    wrong = read({"funding": {"value": "unpaid", "quote": quote}})
    assert wrong.facts["funding"] is None
    assert wrong.dropped == ["funding : « unpaid » ne se lit pas dans la citation"]


def test_nationalite_et_residence_lues_dans_la_citation() -> None:
    quote = "Applicants must be U.S. citizens or permanent residents."
    (c,) = read({"conditions": [cond("citizenship", quote)]}).conditions
    assert (c.kind, c.countries, c.residents, c.readable) == ("citizenship", ("US",), True, True)


def test_un_groupe_de_pays_vient_du_registre_ou_reste_illisible() -> None:
    page = "Open to nationals of CERN Member States and Associate Member States."
    quote = "Open to nationals of CERN Member States and Associate Member States."
    (unknown,) = read({"conditions": [cond("citizenship", quote)]}, page).conditions
    assert unknown.readable is False
    groups = {"CERN Member States": ["CH", "FR", "DE"]}
    (known,) = read({"conditions": [cond("citizenship", quote)]}, page, groups).conditions
    assert known.readable is True
    assert set(known.countries) == {"CH", "FR", "DE"}


def test_l_union_europeenne_est_un_ensemble_de_pays() -> None:
    page = "Applicants must be EU citizens."
    (c,) = read(
        {"conditions": [cond("citizenship", "Applicants must be EU citizens.")]}, page
    ).conditions
    assert "FR" in c.countries and "DE" in c.countries and "CH" not in c.countries


def test_annees_d_etudes() -> None:
    def years(text: str) -> tuple:
        (c,) = read({"conditions": [cond("study_year", text)]}, text).conditions
        return (c.year_min, c.year_min_sure, c.year_max, c.readable)

    assert years("Students in their second or third year of a bachelor's degree.") == (
        2,
        None,
        3,
        True,
    )
    assert years("Open to rising juniors and seniors.") == (2, None, 3, True)
    assert years("Open to sophomores, juniors and seniors.") == (2, None, 4, True)
    assert years(
        "Applicants must have completed at least two years of study by the start of the programme."
    ) == (2, None, None, True)
    # À la candidature ou au début du programme ? La bande reste à vérifier.
    assert years("Applicants must have completed two years of undergraduate study.") == (
        2,
        3,
        None,
        True,
    )
    assert years("First-year students are not eligible.") == (2, None, None, True)
    assert years("Students in their final year are welcome.")[3] is False


def test_niveaux_d_etudes() -> None:
    def levels(text: str) -> tuple:
        (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
        return c.levels

    assert levels("Open to undergraduate or master's students.") == ("bsc", "msc")
    assert levels("Graduate students are not eligible.") == ("bsc",)
    assert levels("Only PhD students may apply.") == ("phd",)


def test_etablissements_cites_rapproches_du_registre_par_egalite() -> None:
    quote = "EPFL students are not eligible for this program."
    (c,) = read({"conditions": [cond("excluded_institution", quote, ["EPFL"])]}).conditions
    assert (c.institutions, c.names) == (("epfl",), ())
    page = "Open to students of Ecole Normale Superieure only."
    (other,) = read(
        {"conditions": [cond("home_institution", page, ["Ecole Normale Superieure"])]}, page
    ).conditions
    assert (other.institutions, other.names) == ((), ("Ecole Normale Superieure",))
    # Un nom que la citation ne contient pas n'est pas un nom cité.
    (ghost,) = read({"conditions": [cond("excluded_institution", quote, ["MIT"])]}).conditions
    assert ghost.readable is False


def test_pays_d_inscription() -> None:
    page = "Applicants must be enrolled at a UK university."
    (c,) = read({"conditions": [cond("enrolled_country", page)]}, page).conditions
    assert c.countries == ("GB",)


def test_dossier_academique() -> None:
    quote = "Two letters of recommendation are required."
    reading = read({"academic": [{"kind": "recommendation_letters", "quote": quote}]})
    assert reading.facts["academic"] == [{"kind": "recommendation_letters", "quote": quote}]


def test_conditions_inconnues_ou_inventees_jetees() -> None:
    reading = read(
        {
            "conditions": [
                cond("citizenship", "Applicants must be Martian citizens."),
                cond(
                    "favourite_colour",
                    "The fellowship is open to students from all universities worldwide.",
                ),
            ]
        }
    )
    assert reading.conditions == []
    assert len(reading.dropped) == 2


def test_la_lecture_complete_se_range_dans_les_exigences() -> None:
    reading = read(
        {
            "deadline": {"quote": "close on 15 January 2027"},
            "conditions": [
                cond("open", "The fellowship is open to students from all universities worldwide.")
            ],
        }
    )
    stored = reading.requirements(text_hash="abc", read_at="2026-10-26T06:00:00+00:00")
    assert stored["research"]["v"] == rr.VERSION
    assert stored["research"]["text_hash"] == "abc"
    assert stored["research"]["conditions"][0]["kind"] == "open"
    # Relu depuis la base : mêmes conditions.
    assert rr.conditions_of(stored) == reading.conditions


def test_un_sigle_ne_se_lit_qu_en_capitales() -> None:
    """« mit » est un mot allemand : seul « MIT » écrit en capitales désigne le MIT."""
    page = "Studierende mit Bachelor-Abschluss sind nicht zugelassen."
    (c,) = read({"conditions": [cond("excluded_institution", page)]}, page).conditions
    assert c.institutions == ()
    page = "Only MIT students may apply."
    (c,) = read({"conditions": [cond("home_institution", page)]}, page).conditions
    assert c.institutions == ("mit",)
