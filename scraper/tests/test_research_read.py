"""Lecture d'une page de programme de recherche (`research_read.py`) : le modèle CITE, le code
vérifie la citation mot pour mot dans la page et en tire lui-même les valeurs — date limite,
dates du programme, financement, conditions d'éligibilité (pays, années, niveaux,
établissements). Une citation introuvable est jetée ; une valeur que le code ne lit pas reste
vide, la phrase gardée « à vérifier »."""

from __future__ import annotations

from datetime import date

import pytest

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
    # « non payé » avec une phrase qui parle d'une allocation : c'est la phrase qui tranche.
    wrong = read({"funding": {"value": "unpaid", "quote": quote}})
    assert wrong.facts["funding"] == {"value": "stipend", "quote": quote}
    # Une phrase sans somme ni mot de paie : rien n'est gardé.
    page = "Accommodation is available on campus."
    none = read({"funding": {"value": "paid", "quote": page}}, page)
    assert none.facts["funding"] is None
    assert none.dropped == ["funding : « paid » ne se lit pas dans la citation"]


def test_nationalite_et_residence_lues_dans_la_citation() -> None:
    quote = "Applicants must be U.S. citizens or permanent residents."
    (c,) = read({"conditions": [cond("citizenship", quote)]}).conditions
    assert (c.kind, c.countries, c.residents, c.readable) == ("citizenship", ("US",), True, True)


def test_un_groupe_de_pays_vient_du_registre_ou_reste_illisible() -> None:
    page = "Open to nationals of CERN Member States and Associate Member States."
    quote = "Open to nationals of CERN Member States and Associate Member States."
    (unknown,) = read({"conditions": [cond("citizenship", quote)]}, page).conditions
    assert unknown.readable is False
    # Un groupe connu à côté d'un inconnu (« Associate Member States ») : illisible, jamais
    # réduit au seul groupe connu.
    half = {"CERN Member States": ["CH", "FR", "DE"]}
    (partial,) = read({"conditions": [cond("citizenship", quote)]}, page, half).conditions
    assert partial.readable is False
    groups = {**half, "Associate Member States": ["IN", "UA"]}
    (known,) = read({"conditions": [cond("citizenship", quote)]}, page, groups).conditions
    assert known.readable is True
    assert set(known.countries) == {"CH", "FR", "DE", "IN", "UA"}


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
    # Citations réelles (registre du 26/10) : « or above » ouvre le haut ; « after completing
    # the first year » se compte comme « completed », à la candidature ou au début.
    assert years(
        "At the time of application, applicants must be enrolled in the 2nd year Bachelor or above."
    ) == (2, None, None, True)
    assert years(
        "You are currently a bachelor or a master's student (not PhD), after completing the first "
        "year of your studies."
    ) == (1, 2, None, True)
    assert years("You will have completed two years of study by start of the programme.") == (
        2,
        None,
        None,
        True,
    )
    assert years(
        "have completed at least 6 semesters of full-time university studies in these fields."
    ) == (3, 4, None, True)


def test_niveaux_d_etudes() -> None:
    def levels(text: str) -> tuple:
        (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
        return c.levels

    assert levels("Open to undergraduate or master's students.") == ("bsc", "msc")
    assert levels("Graduate students are not eligible.") == ("bsc",)
    assert levels("Only PhD students may apply.") == ("phd",)
    # Citations réelles (CERN, Weizmann) : la parenthèse exclut.
    assert levels("Bachelor’s or Master’s degree (not a PhD)") == ("bsc", "msc")
    assert levels("You are currently a bachelor or a master’s student (not PhD)") == ("bsc", "msc")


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


CALTECH_OPEN = "International students are eligible to participate in SURF on the Caltech campus."
CALTECH_JPL = (
    "Only U.S. citizens and U.S. permanent residents are eligible for SURF placements at JPL."
)
MIT_ONLY = (
    "No, the MIT Summer Research Program (MSRP) is only available to undergraduate students "
    "currently enrolled at U.S. institutions."
)


def test_garde_fous_sur_les_erreurs_du_modele() -> None:
    """Lecture réelle du 26/10 (Caltech SURF, MIT MSRP) : ce que le modèle range mal, le code le
    jette ou le laisse « à vérifier » — jamais « non éligible » sur une phrase mal lue."""
    page = (
        "Eligibility Requirements for Caltech Students\n"
        "International students are eligible to participate in SURF on the Caltech campus.\n"
        "Only U.S. citizens and U.S. permanent residents are eligible for SURF placements at JPL.\n"
        "Be a continuing undergraduate student.\n"
        "No, the MIT Summer Research Program (MSRP) is only available to undergraduate students "
        "currently enrolled at U.S. institutions."
    )
    institutions = {**INSTITUTIONS, "caltech": el.Institution("caltech", ("Caltech",), "US")}
    reading = rr.validate(
        {
            "conditions": [
                cond(
                    "home_institution", "Eligibility Requirements for Caltech Students", ["Caltech"]
                ),
                cond("open", CALTECH_OPEN),
                cond("citizenship", CALTECH_JPL),
                cond("study_level", "Be a continuing undergraduate student."),
                cond("open", MIT_ONLY),
            ]
        },
        page,
        today=TODAY,
        institutions=institutions,
        groups={},
    )
    kinds = [(c.kind, c.readable) for c in reading.conditions]
    # Le titre de section et la phrase restrictive rangée en « ouvert » sont jetés.
    assert kinds == [("open", True), ("citizenship", False), ("study_level", True)]
    assert reading.conditions[2].levels == ("bsc",)  # « undergraduate » n'est pas « graduate »
    assert len(reading.dropped) == 2


def test_le_nom_du_programme_n_est_ni_un_pays_ni_un_etablissement() -> None:
    """Lecture réelle du 26/10 : « RISE Germany vermittelt … für nordamerikanische, britische und
    irische Bachelorstudierende » ne réserve rien à l'Allemagne ; « the MIT Summer Research
    Program is only available to … » ne cite pas le MIT comme établissement."""
    rise = (
        "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische "
        "Bachelorstudierende an Hochschulen in Deutschland."
    )
    (c,) = rr.validate(
        {"conditions": [cond("enrolled_country", rise)]},
        rise,
        today=TODAY,
        institutions=INSTITUTIONS,
        groups={},
        programme="RISE Germany",
    ).conditions
    assert set(c.countries) == {"US", "CA", "GB", "IE"}
    page = "the MIT Summer Research Program (MSRP) is only available to undergraduate students."
    (m,) = rr.validate(
        {"conditions": [cond("excluded_institution", page, ["MIT"])]},
        page,
        today=TODAY,
        institutions=INSTITUTIONS,
        groups={},
        programme="MIT Summer Research Program (MSRP)",
    ).conditions
    assert (m.institutions, m.readable) == ((), False)


def test_les_dernieres_annees_dependent_de_la_longueur_du_cursus() -> None:
    text = "If you will be in your final two years of a bachelor's degree by the start."
    (c,) = read({"conditions": [cond("study_year", text)]}, text).conditions
    assert c.readable is False


def test_relecture_spec_pays_exclus_lus_comme_exclus() -> None:
    """« outside Japan », « non-US universities » : le pays nommé est celui qu'on EXCLUT."""
    for text, code in (
        ("Applicants must be enrolled at a university outside Japan.", "JP"),
        ("Open to students from non-US universities.", "US"),
    ):
        (c,) = read({"conditions": [cond("enrolled_country", text)]}, text).conditions
        assert (c.countries, c.negated) == ((code,), True), text
    outside = el.Condition("enrolled_country", "outside Japan", countries=("JP",), negated=True)
    who = el.Applicant.from_profile({"school_country": "CH"}, INSTITUTIONS)
    assert el.judge([outside], who).status == el.ELIGIBLE
    japan = el.Applicant.from_profile({"school_country": "JP"}, INSTITUTIONS)
    assert el.judge([outside], japan).status == el.NON_ELIGIBLE


def test_relecture_spec_la_date_limite_n_est_pas_l_ouverture() -> None:
    assert rr.deadline_of(
        "Applications must be submitted between 1 November 2026 and 16 December 2026."
    ) == date(2026, 12, 16)
    assert rr.deadline_of(
        "The application portal opens on 1 November 2026; deadline 15 January 2027."
    ) == date(2027, 1, 15)
    assert rr.deadline_of(
        "Applications are open from 1 November 2026 to 16 December 2026."
    ) == date(2026, 12, 16)
    # « Open » seul ne dit pas une candidature : un programme aussi est « open from … to … ».
    assert rr.deadline_of("Open from 1 November 2026 to 16 December 2026.") is None


def test_relecture_spec_ni_un_age_ni_une_duree_de_cursus_ne_sont_une_annee() -> None:
    assert rr.years_of("Applicants must be at least 18 years old.") is None
    assert rr.years_of("Students enrolled in a four-year bachelor degree.") is None
    assert rr.years_of(
        "Open to students who have completed 2 years of a 4-year degree by June."
    ) == (
        2,
        None,
        None,
    )


def test_relecture_spec_le_financement_se_lit_dans_le_bon_sens() -> None:
    assert not rr.funding_reads(
        "stipend", "Students must cover their own travel costs and housing."
    )
    assert not rr.funding_reads("paid", "The programme does not provide funding for participants.")
    assert rr.funding_reads("unpaid", "The programme does not provide funding for participants.")
    assert not rr.funding_reads("stipend", "Accommodation is available on campus.")
    assert rr.funding_reads("stipend", "Fellows receive a monthly stipend of CHF 1,800.")
    assert rr.funding_reads("paid", "The students will receive a salary of 28,50 Euro per day.")


def test_relecture_standards_niveaux_admis_et_exclus_dans_une_meme_phrase() -> None:
    def levels(text: str) -> tuple:
        (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
        return c.levels, c.negated

    assert levels("Open to undergraduates; PhD students are not eligible.") == (("bsc",), False)
    assert levels("Students who will not be graduating before the programme.")[0] == ()
    assert levels("PhD students are not eligible.") == (("bsc", "msc"), True)


def test_relecture_standards_annee_apres_une_duree_de_cursus() -> None:
    assert rr.years_of("Students in a 4-year bachelor program, in their 2nd or 3rd year.") == (
        2,
        None,
        3,
    )


def test_relecture_standards_intervalle_mois_jour_jour_annee() -> None:
    assert rr.period_of("The school runs July 6-24, 2027 on campus.") == (
        date(2027, 7, 6),
        date(2027, 7, 24),
    )


def test_relecture_standards_paye_ou_allocation_se_lit_dans_la_citation() -> None:
    assert rr.funding_value("paid", "Fellows receive a monthly stipend of CHF 1,800.") == "stipend"
    assert rr.funding_value("stipend", "Interns receive a salary of 28,50 Euro per day.") == "paid"
    assert rr.funding_value("paid", "Accommodation is the responsibility of the student.") is None


def test_relecture_standards_une_citation_reste_courte() -> None:
    long_quote = "Open to all students worldwide. " * 20
    reading = read({"conditions": [cond("open", long_quote)]}, long_quote)
    assert reading.conditions == []
    assert reading.dropped == ["condition open : citation trop longue"]


def test_seconde_relecture_double_negation_des_pays() -> None:
    """Dans le doute, la condition reste « à vérifier » — jamais « non éligible » sur une phrase
    mal lue (phrases de la seconde relecture, 26/10)."""

    def read_country(text: str, kind: str = "citizenship") -> tuple:
        (c,) = read({"conditions": [cond(kind, text)]}, text).conditions
        return c.countries, c.negated, c.readable

    eu_out = read_country("Students from outside the EU are not eligible.")
    assert (eu_out[1], eu_out[2]) == (False, True) and "FR" in eu_out[0]
    assert read_country("Students from non-EU countries are not eligible.")[1:] == (False, True)
    assert read_country(
        "Students enrolled at universities outside Switzerland are not eligible.",
        "enrolled_country",
    ) == (("CH",), False, True)
    assert (
        read_country(
            "Applicants must be EU citizens; "
            "applicants from outside the EU need a residence permit."
        )[2]
        is False
    )
    assert read_country("Students from both inside and outside the EU can apply.")[2] is False
    assert (
        read_country(
            "International students (non-US) studying at a US institution are eligible.",
            "enrolled_country",
        )[2]
        is False
    )
    # « may apply » ouvre, il n'impose rien : sans « only / must / open to », à vérifier.
    assert read_country("Non-EU students may apply.")[2] is False


def test_seconde_relecture_un_financement_n_est_pas_annule_par_un_frais_non_couvert() -> None:
    assert (
        rr.funding_value(
            "stipend", "Participants receive a stipend of CHF 1,500; travel is not covered."
        )
        == "stipend"
    )
    assert (
        rr.funding_value(
            "stipend",
            "A stipend of $6,000 is provided. Students must cover their own travel costs.",
        )
        == "stipend"
    )
    assert rr.funding_value("paid", "Interns are paid a salary; housing is not provided.") == "paid"
    assert rr.funding_value("unpaid", "This is an unpaid internship.") == "unpaid"
    assert rr.funding_value("unpaid", "The programme does not provide a stipend.") == "unpaid"


def test_seconde_relecture_aucune_date_limite_inventee() -> None:
    assert (
        rr.deadline_of("Applications open 1 November 2026; results are announced 1 March 2027.")
        is None
    )
    assert (
        rr.deadline_of(
            "Candidates are notified on 15 March 2027 and are expected to arrive on 1 July 2027."
        )
        is None
    )
    assert rr.deadline_of(
        "Apply between Nov 1, 2026 and Jan 15, 2027 "
        "for the program from June 1, 2027 to August 1, 2027."
    ) == date(2027, 1, 15)
    assert rr.deadline_of("Applications open on 1 November 2026.") is None
    assert rr.deadline_of(
        "Applications must be submitted between 1 November 2026 and 16 December 2026."
    ) == date(2026, 12, 16)


def test_seconde_relecture_niveaux_exclus() -> None:
    def levels(text: str) -> tuple:
        (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
        return c.levels, c.negated

    for text in (
        "Applicants must not be enrolled in a PhD programme.",
        "No PhD students.",
        "Open to all students, excluding PhD students.",
        "Applicants cannot be PhD students.",
    ):
        assert levels(text) == (("bsc", "msc"), True), text
    # Un diplôme obtenu ne dit pas le niveau d'études en cours : à vérifier.
    for text in (
        "Applicants must not already hold a PhD.",
        "Applicants must hold a bachelor's degree.",
    ):
        (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
        assert c.readable is False, text


# --------------------------------------------------------------------------------------------- #
# Troisième relecture (26/10) : toute négation que le code ne reconnaît pas laisse la condition
# « à vérifier » — jamais un sens inversé. Une négation reconnue compte ; deux s'annulent.
# --------------------------------------------------------------------------------------------- #
def _country(text: str, kind: str = "citizenship") -> tuple:
    (c,) = read({"conditions": [cond(kind, text)]}, text).conditions
    return c.countries, c.negated, c.readable


@pytest.mark.parametrize(
    ("text", "kind", "codes", "negated"),
    [
        ("Applicants who are not EU citizens are not eligible.", "citizenship", "FR", False),
        ("Non-U.S. citizens are not eligible.", "citizenship", "US", False),
        ("Applicants must not be US citizens.", "citizenship", "US", True),
        ("US citizens are not eligible.", "citizenship", "US", True),
        ("We do not accept applications from outside the EU.", "citizenship", "FR", False),
        ("Applications from outside the UK will not be considered.", "citizenship", "GB", False),
        (
            "Applicants must be enrolled at a university outside the U.S.",
            "enrolled_country",
            "US",
            True,
        ),
    ],
)
def test_troisieme_relecture_negations_des_pays(text, kind, codes, negated) -> None:
    countries, neg, readable = _country(text, kind)
    assert readable is True and codes in countries and neg is negated, text


@pytest.mark.parametrize(
    "text",
    [
        "Foreign nationals are not eligible, only US citizens may apply.",
        "Open to students from Swiss and international universities.",
        "Applicants must be EU citizens and must not have previously participated.",
        "Applicants must be enrolled in France, excluding overseas campuses.",
        "Students from any country may apply, including the US.",
    ],
)
def test_troisieme_relecture_pays_dans_le_doute_a_verifier(text) -> None:
    assert _country(text, "enrolled_country")[2] is False, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Interns will not be paid.", "unpaid"),
        ("Participants do not receive a salary.", "unpaid"),
        ("No financial compensation is offered.", "unpaid"),
        ("Students will not receive a stipend.", "unpaid"),
        (
            "Participants receive a stipend of CHF 1,500 although travel costs are not covered.",
            "stipend",
        ),
        ("A stipend of CHF 1,500 is provided (travel and accommodation not included).", "stipend"),
        ("Participants must pay a program fee of CHF 3,000.", None),
        ("Interns are paid a salary, and do not need to cover housing.", "paid"),
        ("Interns are paid a salary and do not need to cover housing.", None),
    ],
)
def test_troisieme_relecture_financement(text, expected) -> None:
    for model in ("paid", "stipend", "unpaid"):
        assert rr.funding_value(model, text) == expected, (model, text)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Applications open 1 November 2026; applicants will be notified by 1 March 2027.", None),
        (
            "Applications remain open until the positions are filled; "
            "the programme runs until 31 August 2027.",
            None,
        ),
        (
            "Reference letters are due 22 January 2027; "
            "the application deadline is 15 January 2027.",
            date(2027, 1, 15),
        ),
        ("The deadline was extended from January 15, 2027 to February 1, 2027.", None),
        ("Application deadline: 15 January 2027.", date(2027, 1, 15)),
        ("Candidates are notified on 15 March 2027.", None),
    ],
)
def test_troisieme_relecture_date_limite(text, expected) -> None:
    assert rr.deadline_of(text) == expected, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("We do not accept PhD students.", (("bsc", "msc"), True)),
        ("PhD students will not be considered.", (("bsc", "msc"), True)),
        ("The program is not intended for PhD students.", (("bsc", "msc"), True)),
        ("Applicants must not yet be enrolled in a PhD program.", None),
        ("Undergraduates who will have graduated by the summer are not eligible.", None),
    ],
)
def test_troisieme_relecture_niveaux(text, expected) -> None:
    (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
    got = (c.levels, c.negated) if c.readable else None
    assert got == expected, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Graduating seniors are not eligible.", None),
        ("Students in their first year of study are not eligible.", None),
        ("Open to third-year and fourth-year students.", (3, None, 4)),
        ("Open to students from the 2nd year of their Bachelor's onwards.", (2, None, None)),
    ],
)
def test_troisieme_relecture_annees(text, expected) -> None:
    assert rr.years_of(text) == expected, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("This is a non-paid position.", "unpaid"),
        ("We are unable to pay a stipend.", "unpaid"),
        ("The internship is not salaried.", "unpaid"),
        ("International students are not eligible for the stipend.", None),
        ("Students do not receive a salary but get a monthly allowance of EUR 600.", None),
    ],
)
def test_troisieme_relecture_financement_suite(text, expected) -> None:
    for model in ("paid", "stipend", "unpaid"):
        assert rr.funding_value(model, text) == expected, (model, text)


def test_troisieme_relecture_une_aide_fermee_n_exclut_personne() -> None:
    assert _country("Non-EU nationals are not eligible for funding.")[2] is False
    (c,) = read(
        {"conditions": [cond("study_level", "PhD students are not eligible for the stipend.")]},
        "PhD students are not eligible for the stipend.",
    ).conditions
    assert c.readable is False
    assert rr.years_of("Students must have at least 2 years of programming experience.") is None


def test_troisieme_relecture_date_limite_en_francais() -> None:
    assert rr.deadline_of("La date limite de candidature est le 15 janvier 2027.") == date(
        2027, 1, 15
    )
    assert rr.deadline_of(
        "Les candidatures sont ouvertes du 1er novembre 2026 au 15 janvier 2027."
    ) == date(2027, 1, 15)


def test_une_citation_qui_n_est_que_la_date_limite_se_lit() -> None:
    """Citations réelles (ETH SSRF, OIST) : la phrase n'est que la date ; rien n'y parle d'un
    autre événement, d'une ouverture ni du programme."""
    assert rr.deadline_of(
        "1st November – 16 December 2026 at 13:00 (Central European Time)."
    ) == date(2026, 12, 16)
    assert rr.deadline_of("October 15, 2026, 23:59 (JST UTC+9)") == date(2026, 10, 15)
    assert rr.deadline_of("The programme runs 1 June 2027 to 31 July 2027.") is None


# --------------------------------------------------------------------------------------------- #
# Quatrième relecture (26/10) : une phrase qui préfère, ferme, excepte ou conseille n'impose
# rien de lisible — « à vérifier » ; une négation sur le versement d'une aide n'en fait pas une
# absence d'aide ; une date n'est une date limite que près d'un mot de candidature.
# --------------------------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    ("kind", "text"),
    [
        ("citizenship", "Non-EU citizens will need a visa."),
        ("citizenship", "Students lacking US citizenship may not apply."),
        ("citizenship", "Open to all applicants with the exception of US citizens."),
        ("citizenship", "The program is closed to US citizens."),
        ("citizenship", "Open to everyone but US citizens."),
        ("citizenship", "Preference will be given to U.S. citizens."),
        ("citizenship", "US citizens are not eligible for this program's stipend."),
        ("citizenship", "Non-U.S. citizens may apply."),
        ("enrolled_country", "Non-EU students may apply."),
    ],
)
def test_quatrieme_relecture_pays(kind, text) -> None:
    assert _country(text, kind)[2] is False, text


@pytest.mark.parametrize(
    "text",
    [
        "Preference is given to master's students.",
        "This program is closed to PhD students.",
        "Doctoral students should apply to our graduate program instead.",
    ],
)
def test_quatrieme_relecture_niveaux(text) -> None:
    (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
    assert c.readable is False, text


@pytest.mark.parametrize(
    "text",
    [
        "Students in their 2nd year of a Bachelor's are typically too early to apply.",
        "Preference is given to third-year students.",
    ],
)
def test_quatrieme_relecture_annees(text) -> None:
    assert rr.years_of(text) is None, text


@pytest.mark.parametrize(
    ("kind", "text", "names"),
    [
        ("excluded_institution", "EPFL students are not eligible for the travel grant.", ["EPFL"]),
        (
            "excluded_institution",
            "Students who are not enrolled at EPFL are not eligible.",
            ["EPFL"],
        ),
        (
            "home_institution",
            "Students from ETH Zurich are invited to apply via the ETH internal call.",
            ["ETH Zurich"],
        ),
    ],
)
def test_quatrieme_relecture_etablissements(kind, text, names) -> None:
    (c,) = read({"conditions": [cond(kind, text, names)]}, text).conditions
    assert c.readable is False, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("The stipend will not be paid until the end of the program.", None),
        ("The stipend is not paid to international students.", None),
        ("Interns are not paid overtime.", None),
        ("Salary: none.", "unpaid"),
        ("Stipend: None", "unpaid"),
        ("Living costs in Zurich are about CHF 2,000 per month.", None),
    ],
)
def test_quatrieme_relecture_financement(text, expected) -> None:
    for model in ("paid", "stipend", "unpaid"):
        assert rr.funding_value(model, text) == expected, (model, text)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "Applications open 1 November 2026; "
            "we will get back to all applicants by 1 March 2027.",
            None,
        ),
        ("Applications open 1 November 2026, and fellows are selected before 1 March 2027.", None),
        ("Applications open 1 November 2026 and housing must be booked by 1 May 2027.", None),
        ("Acceptance emails go out on 15 March 2027.", None),
        ("Applicants must remain enrolled until 30 September 2027.", None),
        (
            "Priority deadline: December 1, 2026. Final deadline: February 1, 2027.",
            date(2027, 2, 1),
        ),
        ("The early application deadline is 1 December 2026.", None),
        ("Applications must be submitted by 15 January 2027.", date(2027, 1, 15)),
        ("Apply by January 15, 2027.", date(2027, 1, 15)),
    ],
)
def test_quatrieme_relecture_date_limite(text, expected) -> None:
    assert rr.deadline_of(text) == expected, text


@pytest.mark.parametrize(
    "text",
    [
        "Students must have at least one year of study remaining after the program.",
        "Applicants should be in the 3rd or 4th year of a Bachelor's or 1st year of a Master's.",
        "Most participants are juniors.",
        "The program targets students in the third year of their bachelor's degree.",
    ],
)
def test_quatrieme_relecture_annees_suite(text) -> None:
    assert rr.years_of(text) is None, text


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("US citizens are barred from applying.", ("US", True, True)),
        ("Most participants come from US universities.", ("US", False, False)),
        ("Open to students of every nationality apart from Swiss nationals.", ("CH", False, False)),
    ],
)
def test_quatrieme_relecture_pays_suite(text, expected) -> None:
    countries, negated, readable = _country(text)
    code, neg, ok = expected
    assert code in countries and readable is ok and (negated is neg or not ok), text


# --------------------------------------------------------------------------------------------- #
# Cinquième relecture (26/10) : tournures réelles des pages REU / SURF / stages de labo européens.
# --------------------------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "Applicants must be undergraduates who will be juniors or seniors in Fall 2027.",
            (2, None, 3),
        ),
        ("Students entering their junior or senior year in fall 2027 are eligible.", (2, None, 3)),
        ("Applicants must have completed their sophomore year by June 2027.", (2, None, None)),
    ],
)
def test_cinquieme_relecture_annees_au_futur(text, expected) -> None:
    assert rr.years_of(text) == expected, text


def test_cinquieme_relecture_un_niveau_aussi_admis_n_est_pas_le_seul() -> None:
    text = "Master's students may also apply."
    (c,) = read({"conditions": [cond("study_level", text)]}, text).conditions
    assert c.readable is False


@pytest.mark.parametrize(
    ("text", "codes", "readable"),
    [
        ("Applicants must be EU/EFTA nationals.", {"FR", "CH", "NO", "IS", "LI"}, True),
        (
            "Only citizens of Finland, Sweden, Norway and Denmark are eligible.",
            {"FI", "SE", "NO", "DK"},
            True,
        ),
        ("Only citizens of Ruritania and Sweden are eligible.", set(), False),
    ],
)
def test_cinquieme_relecture_aucun_pays_ne_disparait(text, codes, readable) -> None:
    countries, _, ok = _country(text)
    assert ok is readable and codes <= set(countries), text


@pytest.mark.parametrize(
    "text",
    [
        "Students must find their own funding (e.g., Erasmus+ grant).",
        "Interns are expected to be funded by their home university "
        "or an Erasmus+ traineeship grant.",
        "Applicants are encouraged to apply for external scholarships.",
    ],
)
def test_cinquieme_relecture_financement_a_trouver_soi_meme(text) -> None:
    for model in ("paid", "stipend", "unpaid"):
        assert rr.funding_value(model, text) is None, (model, text)


def test_cinquieme_relecture_dates_prioritaires_et_autres_demandes() -> None:
    assert (
        rr.deadline_of("Applications received by January 15, 2027 will receive full consideration.")
        is None
    )
    assert rr.deadline_of("The deadline for housing applications is 1 May 2027.") is None


def test_cinquieme_relecture_rise_en_allemand() -> None:
    rise = (
        "RISE Germany vermittelt Forschungspraktika für nordamerikanische, britische und irische "
        "Bachelorstudierende an Hochschulen in Deutschland."
    )
    (c,) = rr.validate(
        {"conditions": [cond("citizenship", rise)]},
        rise,
        today=TODAY,
        institutions=INSTITUTIONS,
        groups={},
        programme="RISE Germany",
    ).conditions
    assert c.readable is True and set(c.countries) == {"US", "CA", "GB", "IE"}


def test_cinquieme_relecture_annees_achevees() -> None:
    assert rr.years_of(
        "Open to students who have completed their 2nd or 3rd year of Bachelor studies."
    ) == (2, None, 4)
    assert rr.years_of(
        "Open to undergraduate students who have completed their sophomore or junior year."
    ) == (2, None, 4)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "Applicants must be current sophomores or juniors who will be returning to their "
            "undergraduate studies in the fall.",
            (2, None, 3),
        ),
        (
            "Students must be in their second or third year of study and must be enrolled in the "
            "fall 2027 semester.",
            None,  # une rentrée nommée ailleurs que sur l'année : à vérifier
        ),
        (
            "Applicants must be sophomores, juniors, or seniors who will be enrolled in an "
            "undergraduate program in fall 2027.",
            None,
        ),
        (
            "Students must be entering their third or fourth year of study in autumn 2027.",
            (2, None, 3),
        ),
    ],
)
def test_sixieme_relecture_le_futur_porte_sur_l_annee_elle_meme(text, expected) -> None:
    assert rr.years_of(text) == expected, text


def test_sixieme_relecture_new_mexico_n_est_pas_le_mexique() -> None:
    countries, _, _ = _country(
        "Open to students enrolled at colleges and universities in New Mexico.", "enrolled_country"
    )
    assert "MX" not in countries


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Applicants must be juniors or seniors in Fall 2027.", (2, None, 3)),
        ("Students must be classified as juniors or seniors in fall 2027.", (2, None, 3)),
        (
            "Eligible students must be juniors or seniors in the 2027-2028 academic year.",
            (2, None, 3),
        ),
        ("Applicants must be sophomores or juniors in the fall of 2027.", (1, None, 2)),
        ("Applicants must be juniors or seniors in the fall 2026 semester.", (3, None, 4)),
        (
            "Applicants should be in their third year of study during the academic year 2026/27.",
            (3, None, 3),
        ),
        (
            "Applicants must be sophomores, juniors, or seniors who will be enrolled in an "
            "undergraduate program in fall 2027.",
            None,
        ),
    ],
)
def test_septieme_relecture_classe_datee_par_la_rentree(text, expected) -> None:
    assert rr.years_of(text, today=TODAY) == expected, text
    # Par la lecture complète aussi (la date du jour vient de `validate`).
    (c,) = read({"conditions": [cond("study_year", text)]}, text).conditions
    got = (c.year_min, c.year_min_sure, c.year_max) if c.readable else None
    assert got == expected, text


@pytest.mark.parametrize(
    "text",
    [
        "Applicants must have junior or senior standing as of Fall 2027.",
        "Applicants must be juniors or seniors by fall 2027.",
        "Open to juniors and seniors (in Fall 2027).",
        "Applicants must be undergraduate juniors or seniors in the 2027 fall semester.",
    ],
)
def test_huitieme_relecture_une_rentree_non_situee_laisse_l_annee_a_verifier(text) -> None:
    assert rr.years_of(text, today=TODAY) is None, text
