"""Éligibilité d'un programme de recherche pour un compte (`scoring/eligibility.py`) : ses
conditions, citées sur la page officielle, confrontées à ce que le compte a déclaré.

Non éligible seulement quand une condition citée et le profil se contredisent ; profil muet,
établissement non reconnu, condition illisible : à vérifier. Rien n'est jamais caché ici —
le verdict sert au classement et à l'écran."""

from __future__ import annotations

from scoring import eligibility as el

INSTITUTIONS = {
    "epfl": el.Institution("epfl", ("EPFL", "École polytechnique fédérale de Lausanne"), "CH"),
    "mit": el.Institution("mit", ("MIT", "Massachusetts Institute of Technology"), "US"),
}

OPEN = el.Condition("open", "Students from all universities worldwide are welcome to apply.")


def ben(**overrides) -> el.Applicant:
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


def gap(verdict: el.Verdict, categorie: str) -> dict:
    return next(g for g in verdict.gaps if g["categorie"] == categorie)


def test_un_programme_ouvert_a_tous_est_eligible() -> None:
    verdict = el.judge([OPEN], ben())
    assert verdict.status == el.ELIGIBLE
    assert verdict.fit_verdict == "ok"
    assert gap(verdict, "ouverture")["citation"] == OPEN.quote


def test_reserve_aux_etudiants_d_un_autre_etablissement_reconnu() -> None:
    mit_only = el.Condition(
        "home_institution", "The program is open to MIT undergraduates only.", institutions=("mit",)
    )
    verdict = el.judge([mit_only], ben())
    assert verdict.status == el.NON_ELIGIBLE
    assert verdict.fit_verdict == "hors_cible"
    g = gap(verdict, "etablissement")
    assert g["citation"] == mit_only.quote
    assert g["statut"] == "manquant"
    assert "EPFL" in g["note"]


def test_ecole_non_reconnue_ou_absente_reste_a_verifier() -> None:
    mit_only = el.Condition(
        "home_institution", "The program is open to MIT undergraduates only.", institutions=("mit",)
    )
    # « EPFL (Lausanne) » n'est égal à aucun nom du registre : jamais par ressemblance.
    for school in ("EPFL (Lausanne)", ""):
        verdict = el.judge([mit_only], ben(school=school))
        assert verdict.status == el.A_VERIFIER
        assert gap(verdict, "etablissement")["niveau"] == "a_risque"


def test_ecole_reconnue_par_un_autre_de_ses_noms_exacts() -> None:
    mit_only = el.Condition(
        "home_institution", "Only MIT students may apply.", institutions=("mit",)
    )
    verdict = el.judge(
        [mit_only], ben(school="massachusetts institute of technology", school_country="US")
    )
    assert verdict.status == el.ELIGIBLE


def test_un_programme_ferme_aux_etudiants_de_son_ecole() -> None:
    not_epfl = el.Condition(
        "excluded_institution",
        "EPFL students are not eligible for this program.",
        institutions=("epfl",),
    )
    verdict = el.judge([OPEN, not_epfl], ben())
    assert verdict.status == el.NON_ELIGIBLE
    g = gap(verdict, "etablissement")
    assert g["exigence"] == "Fermé aux étudiants de EPFL"
    assert g["citation"] == not_epfl.quote
    # Une autre école reconnue passe ; une école inconnue n'est pas « autre » pour autant.
    assert el.judge([OPEN, not_epfl], ben(school="MIT")).status == el.ELIGIBLE
    assert el.judge([OPEN, not_epfl], ben(school="Uni X")).status == el.A_VERIFIER


def test_nationalite_exigee() -> None:
    us_only = el.Condition("citizenship", "Applicants must be U.S. citizens.", countries=("US",))
    assert el.judge([OPEN, us_only], ben()).status == el.NON_ELIGIBLE
    assert el.judge([OPEN, us_only], ben(citizenships=["FR", "US"])).status == el.ELIGIBLE
    unknown = el.judge([OPEN, us_only], ben(citizenships=[]))
    assert unknown.status == el.A_VERIFIER
    assert "nationalité" in gap(unknown, "nationalite")["note"]


def test_residents_permanents_admis_se_lisent_par_le_droit_au_travail() -> None:
    """Un résident permanent travaille sans visa dans son pays de résidence : un compte qui a
    déclaré ses pays sans visa, et pas celui-là, n'en est pas résident."""
    us = el.Condition(
        "citizenship",
        "Open to U.S. citizens and permanent residents.",
        countries=("US",),
        residents=True,
    )
    assert el.judge([OPEN, us], ben()).status == el.NON_ELIGIBLE
    assert el.judge([OPEN, us], ben(work_countries=["CH", "US"])).status == el.A_VERIFIER
    assert el.judge([OPEN, us], ben(work_countries=[])).status == el.A_VERIFIER


def test_nationalite_dans_un_groupe_de_pays() -> None:
    # L'UE se lit comme un ensemble de pays (`countries` déjà développés par la lecture).
    eu = el.Condition("citizenship", "Open to EU nationals.", countries=("FR", "DE", "IT"))
    assert el.judge([OPEN, eu], ben()).status == el.ELIGIBLE


def test_pays_d_inscription() -> None:
    us_school = el.Condition(
        "enrolled_country", "Applicants must be enrolled at a US college.", countries=("US",)
    )
    verdict = el.judge([us_school], ben())
    assert verdict.status == el.NON_ELIGIBLE
    assert gap(verdict, "inscription")["note"] == "toi : inscrit en Suisse"
    assert el.judge([us_school], ben(school_country="")).status == el.A_VERIFIER
    # Remplie, une condition de pays dit aussi à qui le programme est ouvert.
    swiss = el.Condition(
        "enrolled_country", "Open to students of Swiss universities.", countries=("CH",)
    )
    assert el.judge([swiss], ben()).status == el.ELIGIBLE


def test_annee_d_etudes() -> None:
    second_third = el.Condition(
        "study_year", "Students in their second or third year.", year_min=2, year_max=3
    )
    assert el.judge([OPEN, second_third], ben(study_year=2)).status == el.ELIGIBLE
    first = el.judge([OPEN, second_third], ben(study_year=1))
    assert first.status == el.NON_ELIGIBLE
    assert gap(first, "annee")["note"] == "toi : 1re année"
    assert el.judge([OPEN, second_third], ben(study_year=4)).status == el.NON_ELIGIBLE
    assert el.judge([OPEN, second_third], ben(study_year=None)).status == el.A_VERIFIER


def test_annee_d_etudes_ambigue_laisse_une_bande_a_verifier() -> None:
    """« completed two years of study » : à la candidature ou au début du programme ? En 2e
    année on remplit la seconde lecture, pas la première : à vérifier."""
    completed = el.Condition(
        "study_year",
        "Applicants must have completed two years of study.",
        year_min=2,
        year_min_sure=3,
    )
    assert el.judge([OPEN, completed], ben(study_year=1)).status == el.NON_ELIGIBLE
    assert el.judge([OPEN, completed], ben(study_year=2)).status == el.A_VERIFIER
    assert el.judge([OPEN, completed], ben(study_year=3)).status == el.ELIGIBLE


def test_niveau_d_etudes() -> None:
    undergrads = el.Condition("study_level", "Open to undergraduate students.", levels=("bsc",))
    assert el.judge([OPEN, undergrads], ben()).status == el.ELIGIBLE
    assert el.judge([OPEN, undergrads], ben(study_level="bsc_final")).status == el.ELIGIBLE
    assert el.judge([OPEN, undergrads], ben(study_level="msc")).status == el.NON_ELIGIBLE
    assert el.judge([OPEN, undergrads], ben(study_level=None)).status == el.A_VERIFIER


def test_une_condition_illisible_reste_a_verifier_avec_sa_phrase() -> None:
    odd = el.Condition("citizenship", "Open to nationals of partner countries.", readable=False)
    verdict = el.judge([OPEN, odd], ben())
    assert verdict.status == el.A_VERIFIER
    g = gap(verdict, "nationalite")
    assert g["citation"] == odd.quote
    assert g["note"] == "Kairo ne sait pas lire cette condition : à vérifier sur la page"


def test_sans_condition_ou_sans_ouverture_dite_c_est_a_verifier() -> None:
    assert el.judge([], ben()).status == el.A_VERIFIER
    year = el.Condition("study_year", "Second-year students.", year_min=2, year_max=2)
    verdict = el.judge([year], ben())
    assert verdict.status == el.A_VERIFIER
    assert any(g["categorie"] == "ouverture" and g["niveau"] == "a_risque" for g in verdict.gaps)


def test_les_ecarts_sont_ranges_du_plus_bloquant_au_rempli() -> None:
    us_only = el.Condition("citizenship", "U.S. citizens only.", countries=("US",))
    year = el.Condition("study_year", "Second-year students.", year_min=2, year_max=2)
    verdict = el.judge([OPEN, year, us_only], ben(study_year=None))
    assert [g["niveau"] for g in verdict.gaps] == ["hors_cible", "a_risque", "ok"]


def test_annee_de_bachelor_face_a_un_compte_en_master() -> None:
    """Son « année d'études » est celle de son cursus actuel : en master, ses années de bachelor
    sont faites. Un plancher d'années est rempli ; un plafond reste à vérifier."""
    floor = el.Condition("study_year", "Completed 6 semesters.", year_min=3, year_min_sure=4)
    assert el.judge([OPEN, floor], ben(study_level="msc", study_year=1)).status == el.ELIGIBLE
    ceiling = el.Condition("study_year", "Second or third year.", year_min=2, year_max=3)
    verdict = el.judge([OPEN, ceiling], ben(study_level="msc", study_year=1))
    assert verdict.status == el.A_VERIFIER
    assert gap(verdict, "annee")["note"] == "toi : master, 1re année — à vérifier"


def test_exclusion_d_etablissements_que_le_registre_ne_connait_pas() -> None:
    """Caltech SURF (lecture réelle) : « Students from the University of Iceland or from one of
    the following Cambridge colleges … » — une école reconnue dont aucun nom n'est cité n'est pas
    exclue ; une école non reconnue reste à vérifier."""
    iceland = el.Condition(
        "excluded_institution", "Students from the University of Iceland apply separately.",
        names=("University of Iceland",),
    )  # fmt: skip
    assert el.judge([OPEN, iceland], ben()).status == el.ELIGIBLE
    assert el.judge([OPEN, iceland], ben(school="Uni X")).status == el.A_VERIFIER


def test_plusieurs_phrases_de_niveau_s_additionnent_les_exclusions_restent() -> None:
    """OIST (lecture réelle) : « your final two years of a bachelor's degree » OU « any year of a
    master's » — un compte en master est admis par la seconde ; « PhD students are not eligible »
    exclut quand même le doctorat."""
    bachelors = el.Condition(
        "study_level", "final two years of a bachelor's degree", levels=("bsc",)
    )
    masters = el.Condition("study_level", "enrolled in any year of a master's", levels=("msc",))
    no_phd = el.Condition("study_level", "PhD students are not eligible", levels=("bsc", "msc"),
                          negated=True)  # fmt: skip
    conditions = [OPEN, bachelors, masters, no_phd]
    verdict = el.judge(conditions, ben(study_level="msc"))
    assert verdict.status == el.ELIGIBLE
    assert el.judge(conditions, ben(study_level="phd")).status == el.NON_ELIGIBLE
    assert el.judge(conditions, ben(study_level="bsc")).status == el.ELIGIBLE


def test_la_note_ne_dit_jamais_la_nationalite_de_la_personne() -> None:
    # La nationalité ne va jamais dans un prompt (192) ; `fit_gaps` est rendu au modèle d'un client
    # par le MCP (`mcp/src/kairo/eligibility.ts`) : la note dit si elle figure, jamais laquelle.
    cases = [
        el.Condition("citizenship", "Applicants must be U.S. citizens.", countries=("US",)),
        el.Condition("citizenship", "Open to EU nationals.", countries=("FR", "DE", "IT")),
        el.Condition(
            "citizenship", "Not open to French nationals.", countries=("FR",), negated=True
        ),
        el.Condition("citizenship", "Not open to US nationals.", countries=("US",), negated=True),
        el.Condition(
            "citizenship",
            "U.S. citizens and permanent residents.",
            countries=("US",),
            residents=True,
        ),
    ]
    for who in (ben(), ben(citizenships=["FR", "IL"]), ben(work_countries=["CH", "US"])):
        for cond in cases:
            note = gap(el.judge([OPEN, cond], who), "nationalite")["note"]
            for name in ("France", "Israël", "FR", "IL"):
                assert name not in note, (cond.countries, note)
