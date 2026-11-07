"""Un programme de recherche au classement : sa note d'intérêt (l'IA, comme toute offre) est
corrigée par son éligibilité pour le compte (rank-v7) — non éligible descend avec sa raison,
à vérifier un peu, jamais caché ; le visa reste à la règle du lieu. La passe du compte
(`rerank.py`) écrit l'éligibilité dans sa lecture (`fit_verdict`, `fit_gaps`)."""

from __future__ import annotations

import rerank
from scoring import eligibility as el
from scoring import feasibility, ranking, signals

INSTITUTIONS = {
    "epfl": el.Institution("epfl", ("EPFL",), "CH"),
    "mit": el.Institution("mit", ("MIT",), "US"),
}
PROFILE = {
    "work_countries": ["EU", "CH"],
    "visa_countries": ["US"],
    "languages": ["fr", "en"],
    "study_level": "bsc",
    "school": "EPFL",
    "school_country": "CH",
    "citizenships": ["FR"],
    "study_year": 2,
}
OPEN = {"kind": "open", "quote": "Open to students from all universities."}
MIT_ONLY = {"kind": "home_institution", "quote": "MIT students only.", "institutions": ["mit"]}


def seeker(**overrides) -> feasibility.Seeker:
    return feasibility.Seeker.from_profile({**PROFILE, **overrides}, institutions=INSTITUTIONS)


def program(*conditions: dict, country: str = "CH") -> dict:
    return {"v": 4, "countries": [country], "eligibility": list(conditions)}


def test_un_programme_ouvert_garde_sa_note() -> None:
    got = feasibility.rerank(85, "Labo ML.", program(OPEN), seeker())
    assert got.score == 85
    assert "eligibilite:ok" in got.flags


def test_non_eligible_descend_avec_sa_raison() -> None:
    got = feasibility.rerank(85, "Labo ML.", program(MIT_ONLY, country="US"), seeker())
    assert got.score < 30
    assert "eligibilite:non" in got.flags
    assert "non éligible : Réservé aux étudiants de MIT" in got.reason
    assert got.reason.endswith("Labo ML.")


def test_a_verifier_descend_un_peu() -> None:
    got = feasibility.rerank(85, "Labo ML.", program(OPEN), seeker(citizenships=[], school=""))
    assert got.score == 85  # « ouvert à tous » : rien à vérifier sur la nationalité ni l'école
    year = {"kind": "study_year", "quote": "Third-year students.", "year_min": 3, "year_max": 3}
    unsure = feasibility.rerank(85, "Labo ML.", program(OPEN, year), seeker(study_year=None))
    assert 70 <= unsure.score < 85
    assert "eligibilite:à-vérifier" in unsure.flags
    assert "éligibilité à vérifier" in unsure.reason


def test_une_offre_qui_n_est_pas_un_programme_ne_change_pas() -> None:
    plain = {"v": 4, "countries": ["CH"]}
    assert feasibility.rerank(85, "Stage.", plain, seeker()).score == 85


def test_le_barème_et_le_profil_changent_la_version() -> None:
    assert feasibility.RANK_VERSION == "rank-v7"
    assert feasibility.version(seeker()) != feasibility.version(seeker(citizenships=["US"]))
    assert feasibility.version(seeker()) != feasibility.version(seeker(study_year=3))
    # L'école compte par l'établissement reconnu : la même école, autrement écrite, non.
    assert feasibility.version(seeker()) == feasibility.version(seeker(school="epfl"))


def test_les_faits_d_un_programme_portent_ses_conditions_et_pas_le_niveau_du_texte() -> None:
    offer = {
        "kind": "research_program",
        "space": "program",
        "title": "Summer Research Fellowship",
        "location": "Zurich, Suisse",
        "description": "Our PhD students mentor fellows. Master's students are welcome too.",
        "requirements": {"research": {"v": 1, "conditions": [OPEN]}},
    }
    facts = signals.read(offer)
    assert facts["eligibility"] == [OPEN]
    assert "level" not in facts  # « PhD students » dans la page n'est pas une exigence
    # Le texte au catalogue est le résumé écrit par Kairo (en français) : il ne dit pas la
    # langue du programme — aucune règle de langue ne joue (relecture du 26/10).
    french = signals.read({**offer, "description": "Programme de recherche d'été en laboratoire."})
    assert "lang" not in french
    unread = signals.read({**offer, "requirements": None})
    assert "eligibility" not in unread


def ranked_row(**extra) -> dict:
    return {
        "id": "p1",
        "kind": "research_program",
        "title": "SSRF",
        "company": "ETH Zurich",
        "source": "custom:research",
        "signals": {"v": signals.VERSION, "countries": ["CH"], "eligibility": [MIT_ONLY]},
        "duplicate_of": None,
        "fit_verdict": None,
        "fit_gaps": None,
        **extra,
    }


def test_la_passe_du_compte_ecrit_son_eligibilite() -> None:
    ranker = ranking.Ranker.from_profile(PROFILE, institutions=INSTITUTIONS)
    (write,) = rerank.plan_eligibility([ranked_row()], ranker)
    assert write["opportunity_id"] == "p1"
    assert write["fit_verdict"] == "hors_cible"
    assert write["fit_gaps"][0]["citation"] == "MIT students only."
    # Déjà à jour : rien à écrire. Pas un programme, ou pas encore lu : rien non plus.
    same = ranked_row(fit_verdict="hors_cible", fit_gaps=write["fit_gaps"])
    assert rerank.plan_eligibility([same], ranker) == []
    assert rerank.plan_eligibility([ranked_row(kind="internship")], ranker) == []
    unread = ranked_row(signals={"v": signals.VERSION, "countries": ["CH"]})
    assert rerank.plan_eligibility([unread], ranker) == []
