"""La règle « entreprise cible » du classement (`scoring/feasibility.py`, rank-v5).

Un stage éligible chez une entreprise que le compte a mise dans SA liste (migration 175) monte
nettement — une entreprise de rêve (niveau 1) plus qu'une entreprise cible (niveau 2) : une
prime, et les pénalités d'incertitude (visa dont l'annonce ne dit rien, annonce sans texte)
allégées. Les garde-fous restent : doctorat demandé, poste salarié ou confirmé, métier que l'IA
juge hors sujet, visa refusé, pays hors de portée — rien n'y est remonté, la raison le dit.

Cas réels du 20/10/2026 (Citadel, Citadel Securities) et du 21/10 (Goldman Sachs). Les
descriptions reprennent les FAITS des annonces (niveau, lieux) dans nos mots : le texte des
sites n'est pas recopié.
"""

from __future__ import annotations

import unittest

from scoring import ranking, top_firms

PROFILE = {  # le compte du brief : UE + Suisse sans visa, visa aux US / Canada / Royaume-Uni
    "work_countries": ["EU", "CH"],
    "visa_countries": ["US", "CA", "GB"],
    "languages": ["fr", "en"],
    "study_level": "bsc",
}
CATALOGUE = top_firms.load()
FIRMS = ("Citadel Securities", "Citadel", "Goldman Sachs")


def targets(tier: int) -> top_firms.AccountTargets:
    rows = [{"company": name, "tier": tier, "names": [name]} for name in FIRMS]
    return top_firms.for_account(CATALOGUE, rows)


RANKER = ranking.Ranker.from_profile(PROFILE, targets(1))  # entreprises de rêve
TARGET = ranking.Ranker.from_profile(PROFILE, targets(2))  # entreprises cibles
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
GS_PARIS = {  # la reprise Indeed du 21/10 : intérêt 84, présumée retirée à 63 jours
    "title": "2027 | EMEA | Paris | The Core Quantitative Strats | Seasonal/Off Cycle Internship",
    "company": "Goldman Sachs",
    "location": "Paris, A8, FR",
    "space": "internship",
    "description": (
        "A seasonal internship in the quantitative strats team in Paris, open to students in "
        "the penultimate or final year of a bachelor's or master's degree in a quantitative field."
    ),
}
GS_LONDON = {**GS_PARIS, "title": "2027 | EMEA | London | The Core Quantitative Strats | "
             "Summer Analyst", "location": "London, ENG, GB"}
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


class TargetTests(unittest.TestCase):
    def test_an_eligible_internship_in_europe_goes_to_the_very_top(self) -> None:
        got = RANKER.reading(92, "Stage QT chez Citadel Securities.", QT_EUROPE)
        self.assertGreaterEqual(got["score"], 95)
        self.assertIn("entreprise:rêve", got["rank_flags"])
        self.assertTrue(got["score_reason"].startswith("entreprise de rêve (Citadel Securities)"))

    def test_the_bonus_keeps_the_order_and_never_saturates(self) -> None:
        scores = [RANKER.reading(i, "", QT_EUROPE)["score"] for i in (99, 95, 92, 80)]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertEqual(len(set(scores)), 4)
        self.assertLess(scores[0], 100)

    def test_an_eligible_internship_in_a_visa_country_goes_to_the_very_top_too(self) -> None:
        # Décision de Ben du 21/10 : pour une entreprise de rêve, un visa dont l'annonce ne dit
        # rien ne pèse plus rien (le stage SWE Europe de Citadel, à Londres, finit à 95).
        got = RANKER.reading(92, "Stage SWE chez Citadel Securities.", SWE_EUROPE)
        self.assertGreaterEqual(got["score"], 95)
        self.assertEqual(got["score"], RANKER.reading(92, "", QT_EUROPE)["score"])
        self.assertIn("geo:visa", got["rank_flags"])  # le visa reste dit
        self.assertEqual(WITHOUT.reading(92, "", SWE_EUROPE)["score"], 92)

    def test_a_copy_without_text_is_no_longer_sunk(self) -> None:
        before = WITHOUT.reading(92, "Stage QR chez Citadel Securities.", QR_COPY_US)
        got = RANKER.reading(92, "Stage QR chez Citadel Securities.", QR_COPY_US)
        self.assertEqual(before["score"], 83)  # description absente × 0,9 ; aucun malus visa
        self.assertGreaterEqual(got["score"], 85)
        self.assertLess(got["score"], RANKER.reading(92, "", QT_EUROPE)["score"])
        # Un refus écrit reste un refus, même chez une entreprise de rêve.
        refused = {**SWE_EUROPE, "description": SWE_EUROPE["description"]
                   + " We are unable to sponsor visas for this role."}
        self.assertNotIn("entreprise:rêve", RANKER.reading(92, "", refused)["rank_flags"])

    def test_a_phd_internship_stays_at_the_bottom(self) -> None:
        self.assertLess(RANKER.reading(15, "Stage PhD.", QR_PHD)["score"], 10)
        # Même si l'IA s'était trompée sur l'intérêt : le doctorat demandé ferme la porte.
        got = RANKER.reading(85, "Stage QR.", QR_PHD)
        self.assertLess(got["score"], 25)
        self.assertNotIn("entreprise:rêve", got["rank_flags"])
        # La raison dit que l'entreprise est dans la liste, et qu'elle n'a rien changé.
        self.assertTrue(got["score_reason"].startswith("entreprise de rêve (Citadel), sans bonus"))

    def test_without_a_declared_level_a_phd_internship_gets_nothing(self) -> None:
        # Le compte n'a pas dit son niveau : la règle du niveau se tait, la prime aussi.
        unknown = ranking.Ranker.from_profile({**PROFILE, "study_level": None}, targets(1))
        got = unknown.reading(85, "Stage QR.", QR_PHD)
        self.assertNotIn("entreprise:rêve", got["rank_flags"])
        self.assertLessEqual(got["score"], 85)

    def test_a_salaried_or_senior_role_gets_nothing(self) -> None:
        job = {**SWE_EUROPE, "title": "Senior Software Engineer", "space": "job",
               "description": "Ten years of experience building low-latency systems."}
        got = RANKER.reading(40, "Poste salarié.", job)
        before = WITHOUT.reading(40, "Poste salarié.", job)
        self.assertEqual((got["score"], got["rank_flags"]), (before["score"], before["rank_flags"]))
        self.assertEqual(
            got["score_reason"],
            "entreprise de rêve (Citadel Securities), sans bonus · " + before["score_reason"],
        )
        unmarked = {**QR_COPY_US, "title": "Machine Learning Researcher", "location": "London"}
        self.assertNotIn("entreprise:rêve", RANKER.reading(81, "", unmarked)["rank_flags"])

    def test_any_space_counts_when_the_model_sees_a_match(self) -> None:
        # Un vrai stage rangé en poste salarié (l'IA le note au-dessus de 70, son barème plafonne
        # un poste salarié à 49) : la prime joue, quel que soit l'espace.
        full_time = {**QT_EUROPE, "space": "job"}
        self.assertGreater(RANKER.reading(80, "", full_time)["score"], 80)
        program = {**QT_EUROPE, "space": "program"}
        self.assertIn("entreprise:rêve", RANKER.reading(80, "", program)["rank_flags"])

    def test_an_ambiguous_level_above_the_account_gets_nothing(self) -> None:
        # « Student Researcher » : l'annonce laisse penser à un doctorat sans le dire sûrement.
        unsure = {**SWE_EUROPE, "title": "Student Researcher – Intern (Europe)",
                  "description": "Join our research group as a student researcher."}
        facts = ranking.facts_of(unsure)
        if facts.get("level_sure") is not False:  # le lecteur d'annonces a dit autre chose
            facts = {**facts, "level": "phd", "level_sure": False}
            unsure = {**unsure, "signals": {**facts}}
        got = RANKER.reading(85, "", unsure)
        self.assertNotIn("entreprise:rêve", got["rank_flags"])
        self.assertEqual(got["score"], WITHOUT.reading(85, "", unsure)["score"])

    def test_a_role_the_model_finds_off_topic_gets_nothing(self) -> None:
        hr = {**QT_EUROPE, "title": "Human Resources – Intern (Europe)"}
        self.assertEqual(RANKER.reading(30, "RH.", hr)["score"], 30)
        self.assertEqual(TARGET.reading(69, "RH.", hr)["score"], 69)

    def test_another_employer_is_untouched(self) -> None:
        other = {**QT_EUROPE, "company": "Dataiku"}
        self.assertEqual(
            shown(RANKER.reading(90, "", other)), shown(WITHOUT.reading(90, "", other))
        )

    def test_the_targets_of_the_account_enter_the_ranking_version(self) -> None:
        self.assertNotEqual(RANKER.version, WITHOUT.version)
        self.assertNotEqual(RANKER.version, TARGET.version)
        empty = ranking.Ranker.from_profile(PROFILE, top_firms.for_account(CATALOGUE, []))
        self.assertEqual(empty.version, WITHOUT.version)


class TierTests(unittest.TestCase):
    """Rêve plus fort que cible ; une cible monte nettement ; la faisabilité reste dite."""

    def test_a_dream_rises_more_than_a_target_which_rises_clearly(self) -> None:
        cases = ((QT_EUROPE, 92), (SWE_EUROPE, 92), (QR_COPY_US, 92), (GS_LONDON, 91))
        for offer, interest in cases:
            plain = WITHOUT.reading(interest, "", offer)["score"]
            target = TARGET.reading(interest, "", offer)["score"]
            dream = RANKER.reading(interest, "", offer)["score"]
            self.assertLess(plain, target, offer["title"])
            self.assertLess(target, dream, offer["title"])

    def test_a_target_in_a_visa_country_climbs_above_the_inbox_threshold(self) -> None:
        # Le cas du brief : 91 d'intérêt, Londres (visa à obtenir) — aucun malus visa.
        self.assertEqual(WITHOUT.reading(91, "", GS_LONDON)["score"], 91)
        target = TARGET.reading(91, "", GS_LONDON)
        self.assertGreaterEqual(target["score"], 70)  # le seuil de l'Inbox par défaut
        self.assertIn("geo:visa", target["rank_flags"])  # le visa reste dit
        self.assertIn("Royaume-Uni : visa à obtenir", target["score_reason"])
        self.assertGreaterEqual(RANKER.reading(91, "", GS_LONDON)["score"], 85)

    def test_the_offer_that_started_it_all_goes_to_the_top(self) -> None:
        self.assertEqual(WITHOUT.reading(84, "", GS_PARIS)["score"], 84)
        dream = RANKER.reading(84, "Off-cycle quant strats.", GS_PARIS)
        self.assertGreaterEqual(dream["score"], 90)
        self.assertEqual(
            dream["score_reason"],
            "entreprise de rêve (Goldman Sachs) · France : sans visa · intérêt 84"
            " — Off-cycle quant strats.",
        )
        target = TARGET.reading(84, "", GS_PARIS)
        self.assertTrue(target["score_reason"].startswith("entreprise cible (Goldman Sachs)"))
        self.assertIn("entreprise:cible", target["rank_flags"])

    def test_out_of_reach_stays_out_of_reach_for_a_dream_too(self) -> None:
        tokyo = {**GS_PARIS, "location": "Tokyo, Japan"}
        plain = WITHOUT.reading(89, "", tokyo)
        dream = RANKER.reading(89, "", tokyo)
        self.assertEqual(dream["score"], plain["score"])
        self.assertIn("geo:hors-zone", dream["rank_flags"])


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
        self.assertEqual(asia["score"], 79)  # région imprécise × 0,9 ; aucun malus géographique
        self.assertIn("geo:hors-zone", asia["rank_flags"])
        self.assertNotIn("entreprise:rêve", asia["rank_flags"])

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

    def __init__(self, targets: dict[str, list[dict]], error: Exception | None = None) -> None:
        self.targets = targets
        self.error = error
        self.calls: list[tuple[str, dict]] = []

    def table(self, name: str) -> _Rows:
        return _Rows([PROFILE] if name == "profile" else [])

    def rpc(self, name: str, params: dict) -> _Rows:
        self.calls.append((name, params))
        if self.error is not None:
            raise self.error
        return _Rows(self.targets.get(params["p_user"], []))


class _ApiError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


GS_ROW = {"company": "Goldman Sachs", "tier": 1, "names": ["Goldman Sachs"]}


class LoadTests(unittest.TestCase):
    """`ranking.load` : la liste du compte pour lequel on agit, rien de codé pour personne."""

    def test_each_account_ranks_with_its_own_list(self) -> None:
        client = _Client({"ben": [GS_ROW]})
        mine = ranking.load(client, "ben")
        self.assertEqual(mine.target(GS_PARIS), top_firms.Target("Goldman Sachs", 1))
        self.assertEqual(client.calls, [("kairo_company_targets", {"p_user": "ben"})])
        theirs = ranking.load(client, "alice")
        self.assertIsNone(theirs.target(GS_PARIS))  # sa liste à elle est vide : rien d'office
        self.assertEqual(theirs.version, WITHOUT.version)

    def test_before_the_migration_the_ranking_ignores_targets(self) -> None:
        for code in ("PGRST202", "42883"):  # fonction absente : 175 pas encore appliquée
            got = ranking.load(_Client({}, _ApiError(code)), "ben")
            self.assertIsNone(got.target(GS_PARIS))

    def test_any_other_failure_stops_the_ranking(self) -> None:
        # Une panne ne doit pas réécrire un classement sans les cibles du compte.
        with self.assertRaises(_ApiError):
            ranking.load(_Client({}, _ApiError("57014")), "ben")


if __name__ == "__main__":
    unittest.main()
