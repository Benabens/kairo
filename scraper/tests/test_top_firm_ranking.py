"""La règle « firme de tête » du classement (`scoring/feasibility.py`, rank-v4).

Un stage éligible chez une firme de tête du compte finit en tête : une petite prime, et les
pénalités d'incertitude (visa dont l'annonce ne dit rien, annonce sans texte) allégées. Les
garde-fous restent : doctorat demandé, poste salarié ou confirmé, métier que l'IA juge hors
sujet, visa refusé, pays hors de portée — rien n'y est remonté.

Cas réels du 20/10/2026 (Citadel, Citadel Securities). Les descriptions reprennent les FAITS
des annonces (niveau, lieux) dans nos mots : le texte des sites n'est pas recopié.
"""

from __future__ import annotations

import unittest
from unittest import mock

from scoring import ranking, top_firms

PROFILE = {  # le compte du brief : UE + Suisse sans visa, visa aux US / Canada / Royaume-Uni
    "work_countries": ["EU", "CH"],
    "visa_countries": ["US", "CA", "GB"],
    "languages": ["fr", "en"],
    "study_level": "bsc",
}
FIRMS = top_firms.for_account(top_firms.load(), [])
RANKER = ranking.Ranker.from_profile(PROFILE, FIRMS)
WITHOUT = ranking.Ranker.from_profile(PROFILE)

QT_EUROPE = {
    "title": "Quantitative Trading – Intern (Europe)",
    "company": "Citadel Securities",
    "location": "Amsterdam, London, Paris",
    "space": "internship",
    "description": (
        "An eleven-week summer internship on our trading desks. You are pursuing a "
        "bachelor's or master's degree in mathematics, computer science, physics or a "
        "related field, and you enjoy thinking about markets quantitatively."
    ),
}
SWE_EUROPE = {
    "title": "Software Engineer – Intern (Europe)",
    "company": "Citadel Securities",
    "location": "London",
    "space": "internship",
    "description": (
        "An eleven-week internship building trading technology in small teams. Pursuing a "
        "bachelor's, master's or PhD in computer science or a related field."
    ),
}
QR_PHD = {
    "title": "Quantitative Researcher – PhD Intern (Europe)",
    "company": "Citadel",
    "location": "London",
    "space": "internship",
    "description": "A summer internship for students enrolled in a PhD programme.",
}
QR_COPY_US = {  # la copie LinkedIn du 20/10 : sans texte
    "title": "Quantitative Research Analyst – Intern (US)",
    "company": "Citadel Securities",
    "location": "New York, NY, USA",
    "space": "internship",
    "description": "",
}


def shown(reading: dict) -> tuple:
    """Ce que le compte voit d'une lecture (sans la version, qui change forcément)."""
    return reading["score"], reading["score_reason"], reading["rank_flags"]


class TopFirmTests(unittest.TestCase):
    def test_an_eligible_internship_in_europe_goes_to_the_very_top(self) -> None:
        got = RANKER.reading(92, "Stage QT chez Citadel Securities.", QT_EUROPE)
        self.assertGreaterEqual(got["score"], 95)
        self.assertIn("firme:tête", got["rank_flags"])
        self.assertIn("firme de tête (Citadel Securities)", got["score_reason"])

    def test_the_bonus_keeps_the_order_and_never_saturates(self) -> None:
        scores = [RANKER.reading(i, "", QT_EUROPE)["score"] for i in (99, 95, 92, 80)]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertEqual(len(set(scores)), 4)
        self.assertLess(scores[0], 100)

    def test_an_eligible_internship_in_a_visa_country_goes_to_the_very_top_too(self) -> None:
        # Décision de Ben du 21/10 : pour une firme de tête, un visa dont l'annonce ne dit
        # rien ne pèse plus rien (le stage SWE Europe de Citadel, à Londres, finit à 95).
        got = RANKER.reading(92, "Stage SWE chez Citadel Securities.", SWE_EUROPE)
        self.assertGreaterEqual(got["score"], 95)
        self.assertEqual(got["score"], RANKER.reading(92, "", QT_EUROPE)["score"])
        self.assertIn("geo:visa", got["rank_flags"])  # le visa reste dit
        self.assertLess(WITHOUT.reading(92, "", SWE_EUROPE)["score"], 60)  # avant : 51

    def test_a_copy_without_text_is_no_longer_sunk(self) -> None:
        before = WITHOUT.reading(92, "Stage QR chez Citadel Securities.", QR_COPY_US)
        got = RANKER.reading(92, "Stage QR chez Citadel Securities.", QR_COPY_US)
        self.assertEqual(before["score"], 46)  # la note du 20/10 en prod
        self.assertGreaterEqual(got["score"], 85)
        self.assertLess(got["score"], RANKER.reading(92, "", QT_EUROPE)["score"])
        # Un refus écrit reste un refus, même chez une firme de tête.
        refused = {**SWE_EUROPE, "description": SWE_EUROPE["description"]
                   + " We are unable to sponsor visas for this role."}
        self.assertNotIn("firme:tête", RANKER.reading(92, "", refused)["rank_flags"])

    def test_a_phd_internship_stays_at_the_bottom(self) -> None:
        self.assertLess(RANKER.reading(15, "Stage PhD.", QR_PHD)["score"], 10)
        # Même si l'IA s'était trompée sur l'intérêt : le doctorat demandé ferme la porte.
        got = RANKER.reading(85, "Stage QR.", QR_PHD)
        self.assertLess(got["score"], 25)
        self.assertNotIn("firme:tête", got["rank_flags"])

    def test_without_a_declared_level_a_phd_internship_gets_nothing(self) -> None:
        # Le compte n'a pas dit son niveau : la règle du niveau se tait, la prime aussi.
        unknown = ranking.Ranker.from_profile({**PROFILE, "study_level": None}, FIRMS)
        got = unknown.reading(85, "Stage QR.", QR_PHD)
        self.assertNotIn("firme:tête", got["rank_flags"])
        self.assertLessEqual(got["score"], 85)

    def test_a_salaried_or_senior_role_gets_nothing(self) -> None:
        job = {**SWE_EUROPE, "title": "Senior Software Engineer", "space": "job",
               "description": "Ten years of experience building low-latency systems."}
        self.assertEqual(
            shown(RANKER.reading(40, "Poste salarié.", job)),
            shown(WITHOUT.reading(40, "Poste salarié.", job)),
        )
        unmarked = {**QR_COPY_US, "title": "Machine Learning Researcher", "location": "London"}
        self.assertNotIn("firme:tête", RANKER.reading(81, "", unmarked)["rank_flags"])

    def test_a_role_the_model_finds_off_topic_gets_nothing(self) -> None:
        hr = {**QT_EUROPE, "title": "Human Resources – Intern (Europe)"}
        self.assertEqual(RANKER.reading(30, "RH.", hr)["score"], 30)

    def test_another_employer_is_untouched(self) -> None:
        other = {**QT_EUROPE, "company": "Dataiku"}
        self.assertEqual(
            shown(RANKER.reading(90, "", other)), shown(WITHOUT.reading(90, "", other))
        )

    def test_the_firms_of_the_account_enter_the_ranking_version(self) -> None:
        listed = ranking.Ranker.from_profile(
            PROFILE, top_firms.for_account(top_firms.load(), ["Ubisoft"])
        )
        self.assertNotEqual(RANKER.version, WITHOUT.version)
        self.assertNotEqual(RANKER.version, listed.version)


REGION_EUROPE = {  # ce que le sitemap de Citadel donne : la région, pas les villes
    "title": "Quantitative Research Analyst Intern – BS/MS (Europe)",
    "company": "Citadel Securities",
    "location": "Europe",
    "space": "internship",
    "description": "",
}


class RegionTests(unittest.TestCase):
    """Une région (« Europe », « Asia ») tient lieu de lieu : elle se lit par les pays qu'elle
    couvre, sans jamais nommer un pays que l'annonce ne dit pas."""

    def test_l_europe_d_une_firme_de_tete_ne_passe_pas_derriere_les_etats_unis(self) -> None:
        europe = RANKER.reading(88, "", REGION_EUROPE)
        us = RANKER.reading(88, "", {**REGION_EUROPE, "title": "Quantitative Research Analyst "
                                     "Intern – BS/MS (US)", "location": "United States"})
        self.assertGreaterEqual(europe["score"], us["score"])
        self.assertGreaterEqual(europe["score"], 90)
        self.assertIn("Europe", europe["score_reason"])
        self.assertNotIn("France", europe["score_reason"])  # aucun pays inventé

    def test_l_asie_est_hors_de_portee_pour_ce_compte(self) -> None:
        asia = RANKER.reading(88, "", {**REGION_EUROPE, "location": "Asia",
                                        "title": "Software Engineer – Intern (Asia)"})
        self.assertLess(asia["score"], 25)
        self.assertIn("geo:hors-zone", asia["rank_flags"])
        self.assertNotIn("firme:tête", asia["rank_flags"])

    def test_hors_firme_de_tete_une_region_mixte_reste_un_lieu_a_preciser(self) -> None:
        other = WITHOUT.reading(88, "", {**REGION_EUROPE, "company": "Dataiku"})
        self.assertIn("geo:inconnu", other["rank_flags"])
        self.assertLess(other["score"], 88)

    def test_une_region_entierement_dans_les_pays_du_compte_est_sans_visa(self) -> None:
        everywhere = ranking.Ranker.from_profile(
            {**PROFILE, "work_countries": ["EU", "CH", "GB"], "visa_countries": []}
        )
        got = everywhere.reading(88, "", {**REGION_EUROPE, "company": "Dataiku"})
        self.assertNotIn("geo:inconnu", got["rank_flags"])
        self.assertIn("Europe : sans visa", got["score_reason"])


class _Rows:
    def __init__(self, rows: list[dict]) -> None:
        self.data = rows

    def __getattr__(self, name: str):  # select / eq / limit : la même requête
        return lambda *args, **kwargs: self if name != "execute" else self


class _Client:
    """Le client d'un compte, tel que `db.get_client(acting_for=…)` le rend."""

    def __init__(self, user_id: str, *, owner: bool) -> None:
        self.kairo_user_id = user_id
        self.kairo_is_owner = owner

    def table(self, name: str) -> _Rows:
        return _Rows([PROFILE] if name == "profile" else [])


UBISOFT = {**QT_EUROPE, "company": "Ubisoft"}


class LoadTests(unittest.TestCase):
    """`ranking.load` : les firmes de tête de chaque compte, sans rien de codé pour personne."""

    @mock.patch.object(top_firms, "owner_list", return_value=["Ubisoft", "Jane Street"])
    def test_the_owner_ranks_with_his_list(self, _list) -> None:
        mine = ranking.load(_Client("ben", owner=True), "ben")
        self.assertEqual(mine.top_firm(UBISOFT), "Ubisoft")
        self.assertEqual(mine.top_firm({**QT_EUROPE, "company": "Optiver"}), "Optiver")
        self.assertIsNone(mine.top_firm({**QT_EUROPE, "company": "Goldman Sachs"}))

    @mock.patch.object(top_firms, "owner_list", return_value=["Ubisoft"])
    def test_another_account_ranks_with_the_catalogue(self, owner_list) -> None:
        theirs = ranking.load(_Client("alice", owner=False), "alice")
        self.assertIsNone(theirs.top_firm(UBISOFT))  # la liste du propriétaire n'est pas la sienne
        bank = {**QT_EUROPE, "company": "Goldman Sachs"}
        self.assertEqual(theirs.top_firm(bank), "Goldman Sachs")
        owner_list.assert_not_called()

    def test_only_an_internship_counts(self) -> None:
        theirs = ranking.load(_Client("alice", owner=False), "alice")
        self.assertIsNone(theirs.top_firm({**QT_EUROPE, "space": "job"}))
        self.assertEqual(theirs.top_firm(QT_EUROPE), "Citadel Securities")


if __name__ == "__main__":
    unittest.main()
