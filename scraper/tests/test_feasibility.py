"""Faisabilité d'une offre pour UN compte : sa note d'intérêt, corrigée par le lieu, le
niveau et la langue (`scoring/feasibility.py`).

Le compte de test est celui du brief du 12/10 : autorisé à travailler dans l'UE / EEE et en
Suisse, visa nécessaire aux États-Unis, au Canada et au Royaume-Uni, bachelor en cours.
"""

from __future__ import annotations

import unittest

from scoring.feasibility import Seeker, rerank, version
from scoring.top_firms import Target

PROFILE = {
    "work_countries": ["EU", "CH"],
    "visa_countries": ["US", "CA", "GB"],
    "languages": ["fr", "en"],
    "study_level": "bsc",
}
SEEKER = Seeker.from_profile(PROFILE)
BASE = "Stage ML chez une firme prioritaire."


def facts(*countries: str, **extra) -> dict:
    return {"v": 1, **({"countries": list(countries)} if countries else {}), **extra}


class PlaceTests(unittest.TestCase):
    def test_a_country_where_the_account_may_work_costs_nothing(self) -> None:
        got = rerank(90, BASE, facts("DE"), SEEKER)
        self.assertEqual(got.score, 90)
        self.assertEqual(got.flags, ())
        self.assertIn("Allemagne", got.reason)
        self.assertIn("sans visa", got.reason)
        self.assertTrue(got.reason.endswith(BASE))

    def test_eea_and_switzerland_count(self) -> None:
        for country in ("FR", "NL", "IE", "NO", "CH"):
            self.assertEqual(rerank(80, BASE, facts(country), SEEKER).score, 80, country)

    def test_a_visa_country_keeps_its_score_and_is_badged(self) -> None:
        got = rerank(96, BASE, facts("US"), SEEKER)  # Meta, New York
        self.assertEqual(got.score, 96)
        self.assertEqual(got.flags, ("geo:visa",))
        self.assertIn("États-Unis", got.reason)
        self.assertIn("visa", got.reason)

    def test_an_unlisted_country_is_badged_but_not_penalised(self) -> None:
        got = rerank(92, BASE, facts("TW"), SEEKER)  # NVIDIA, Taipei
        self.assertEqual(got.score, 92)
        self.assertEqual(got.flags, ("geo:hors-zone",))
        self.assertIn("Taïwan", got.reason)
        self.assertEqual(rerank(92, BASE, facts("CN"), SEEKER).score, 92)
        self.assertEqual(rerank(93, BASE, facts("HK"), SEEKER).score, 93)
        self.assertEqual(rerank(92, BASE, facts("IL"), SEEKER).score, 92)

    def test_worldwide_turns_every_foreign_country_into_visa_to_obtain(self) -> None:
        got = rerank(92, BASE, facts("TW"), Seeker.from_profile({**PROFILE, "worldwide": True}))
        self.assertEqual((got.score, got.flags), (92, ("geo:visa",)))

    def test_explicit_sponsorship_lifts_most_of_the_penalty(self) -> None:
        visa = rerank(96, BASE, facts("US", sponsor="offered"), SEEKER)
        self.assertEqual(visa.score, 96)
        self.assertEqual(visa.flags, ("geo:visa", "visa:sponsorisé"))
        self.assertIn("sponsorisé", visa.reason)
        far = rerank(92, BASE, facts("TW", sponsor="offered"), SEEKER)
        self.assertEqual(far.score, 92)

    def test_explicit_refusal_closes_the_door(self) -> None:
        got = rerank(96, BASE, facts("US", sponsor="refused"), SEEKER)
        self.assertEqual(got.score, 19)
        self.assertEqual(got.flags, ("geo:visa", "visa:refusé"))
        # Dans un pays où le compte travaille déjà, la phrase ne change rien.
        self.assertEqual(rerank(90, BASE, facts("DE", sponsor="refused"), SEEKER).score, 90)

    def test_explicit_refusal_keeps_a_target_visible_in_the_default_inbox(self) -> None:
        got = rerank(
            96, BASE, facts("US", sponsor="refused"), SEEKER,
            target=Target("Meta", 2),
        )
        self.assertEqual(got.score, 70)
        self.assertIn("visa:refusé", got.flags)

    def test_the_best_of_several_places_counts(self) -> None:
        got = rerank(
            95, BASE, facts("GB", "US", "NL"), SEEKER
        )  # HRT : Londres, New York, Amsterdam
        self.assertEqual(got.score, 95)
        self.assertIn("Pays-Bas", got.reason)
        self.assertEqual(rerank(95, BASE, facts("TW", "US"), SEEKER).flags, ("geo:visa",))

    def test_a_place_the_posting_does_not_give_is_flagged_and_barely_moves(self) -> None:
        got = rerank(92, BASE, facts(), SEEKER)  # Cloudflare : « In-Office »
        self.assertEqual((got.score, got.flags), (83, ("geo:inconnu",)))
        self.assertIn("lieu non précisé", got.reason)
        # Sans pays déclaré par le compte, le lieu ne compte pas du tout.
        self.assertEqual(
            rerank(92, BASE, facts(), Seeker.from_profile({"languages": ["en"]})).score, 92
        )


class LevelTests(unittest.TestCase):
    def test_a_hard_enrollment_country_requirement_closes_the_score(self) -> None:
        seeker = Seeker.from_profile({**PROFILE, "school_country": "CH"})
        got = rerank(
            88,
            BASE,
            facts(
                "NL",
                eligibility=[{
                    "kind": "enrolled_country",
                    "quote": "Be enrolled in a Dutch University in a Bachelor or a Master",
                    "countries": ["NL"],
                }],
            ),
            seeker,
        )
        self.assertEqual(got.score, 26)
        self.assertEqual(got.flags, ("eligibilite:non",))
        self.assertIn("non éligible", got.reason)
        self.assertIn("Réservé aux étudiants inscrits : Pays-Bas", got.reason)
        self.assertIn("Be enrolled in a Dutch University", got.reason)

    def test_a_hard_requirement_with_an_incomplete_profile_stays_to_verify(self) -> None:
        got = rerank(
            88,
            BASE,
            facts(
                "NL",
                eligibility=[{
                    "kind": "enrolled_country",
                    "quote": "Be enrolled in a Dutch University",
                    "countries": ["NL"],
                }],
            ),
            SEEKER,
        )
        self.assertEqual(got.score, 79)
        self.assertEqual(got.flags, ("eligibilite:à-vérifier",))

    def test_a_master_asked_from_a_bachelor_student(self) -> None:
        got = rerank(
            88, BASE, facts("FR", level="msc", level_sure=True, level_quote="fin d’études"), SEEKER
        )
        self.assertEqual(got.score, 35)
        self.assertEqual(got.flags, ("niveau:trop-haut",))
        self.assertIn("master", got.reason)
        self.assertIn("fin d’études", got.reason)

    def test_a_doctorate_asked_from_a_bachelor_student(self) -> None:
        got = rerank(85, BASE, facts("CH", level="phd", level_sure=True), SEEKER)
        self.assertEqual(got.score, 17)
        self.assertIn("doctorat", got.reason)

    def test_an_ambiguous_level_is_flagged_and_barely_moves(self) -> None:
        got = rerank(
            92,
            BASE,
            facts("CH", level="msc", level_sure=False, level_quote="Student Researcher"),
            SEEKER,
        )
        self.assertEqual(got.score, 78)
        self.assertEqual(got.flags, ("niveau:à-vérifier",))
        self.assertIn("à vérifier", got.reason)
        self.assertIn("Student Researcher", got.reason)

    def test_a_level_the_account_has_costs_nothing(self) -> None:
        master = Seeker.from_profile({**PROFILE, "study_level": "msc"})
        got = rerank(88, BASE, facts("FR", level="msc", level_sure=True), master)
        self.assertEqual((got.score, got.flags), (88, ()))
        doctor = Seeker.from_profile({**PROFILE, "study_level": "phd"})
        self.assertEqual(
            rerank(85, BASE, facts("CH", level="phd", level_sure=True), doctor).score, 85
        )

    def test_one_step_above_costs_less_than_two(self) -> None:
        final_year = Seeker.from_profile({**PROFILE, "study_level": "bsc_final"})
        one = rerank(90, BASE, facts("FR", level="msc", level_sure=True), final_year).score
        two = rerank(90, BASE, facts("FR", level="msc", level_sure=True), SEEKER).score
        self.assertEqual((one, two), (63, 36))


class LanguageTests(unittest.TestCase):
    def test_a_posting_in_a_language_the_account_does_not_speak(self) -> None:
        got = rerank(80, BASE, facts("DE", lang="de"), SEEKER)
        self.assertEqual(got.score, 24)
        self.assertEqual(got.flags, ("langue:non-parlée",))
        self.assertIn("allemand", got.reason)

    def test_a_language_only_hinted_by_the_title_is_flagged_and_barely_moves(self) -> None:
        # « Software Engineer Intern (m/w/d) » à Berlin, sans texte : peut-être en anglais.
        got = rerank(90, BASE, facts("DE", lang="de", lang_sure=False), SEEKER)
        self.assertEqual((got.score, got.flags), (77, ("langue:à-vérifier",)))
        self.assertIn("langue à vérifier", got.reason)
        self.assertIn("allemand", got.reason)

    def test_a_spoken_language_costs_nothing(self) -> None:
        self.assertEqual(rerank(80, BASE, facts("FR", lang="fr"), SEEKER).score, 80)
        self.assertEqual(rerank(80, BASE, facts("IE", lang="en"), SEEKER).score, 80)

    def test_naver_cloud_seoul_in_korean(self) -> None:
        got = rerank(92, BASE, facts("KR", lang="ko"), SEEKER)
        self.assertEqual(got.score, 28)
        self.assertEqual(got.flags, ("geo:hors-zone", "langue:non-parlée"))
        self.assertIn("Corée du Sud", got.reason)
        self.assertIn("coréen", got.reason)


class ContractTypeTests(unittest.TestCase):
    """Une annonce rangée en stage qui n'en est pas un : la seule règle qui ne dépend pas du
    profil — personne ne cherche un poste salarié dans ses stages."""

    BLANK = Seeker.from_profile({})

    def test_a_probable_salaried_job_lands_below_every_real_internship(self) -> None:
        # Anthropic, Zurich : « Research Engineer, Cybersecurity RL », noté 92 comme un stage.
        got = rerank(92, BASE, facts("CH", role="unmarked"), SEEKER)
        self.assertEqual((got.score, got.flags), (46, ("type:à-vérifier",)))
        self.assertIn("titre sans mention de stage : poste salarié probable", got.reason)
        self.assertIn("intérêt 92", got.reason)
        self.assertTrue(got.reason.endswith(BASE))
        for interest in (100, 95, 88, 80):  # même le meilleur passe sous le plafond des postes
            self.assertLessEqual(rerank(interest, BASE, facts(role="unmarked"), SEEKER).score, 50)

    def test_a_senior_title_goes_lower_still(self) -> None:
        got = rerank(88, BASE, facts("CH", role="senior"), SEEKER)  # Gravis, « Senior ML Engineer »
        self.assertEqual((got.score, got.flags), (26, ("type:poste-confirmé",)))
        self.assertIn("poste confirmé, pas un stage", got.reason)

    def test_it_applies_whatever_the_profile_says(self) -> None:
        got = rerank(92, BASE, facts(role="unmarked"), self.BLANK)
        self.assertEqual((got.score, got.flags), (46, ("type:à-vérifier",)))

    def test_it_adds_to_the_other_rules(self) -> None:
        got = rerank(90, BASE, facts("US", role="unmarked"), SEEKER)  # visa × poste salarié
        self.assertEqual(got.score, 45)
        self.assertEqual(got.flags, ("geo:visa", "type:à-vérifier"))

    def test_an_internship_is_left_alone(self) -> None:
        self.assertEqual(rerank(92, BASE, facts("CH"), SEEKER).score, 92)
        self.assertEqual(rerank(92, BASE, facts("CH", role="autre"), SEEKER).score, 92)


class NeutralProfileTests(unittest.TestCase):
    def test_nothing_declared_changes_nothing(self) -> None:
        blank = Seeker.from_profile({})
        got = rerank(92, BASE, facts("KR", lang="ko", level="phd", level_sure=True), blank)
        self.assertEqual((got.score, got.reason, got.flags), (92, BASE, ()))
        self.assertEqual(Seeker.from_profile(None), blank)

    def test_each_rule_needs_its_own_field(self) -> None:
        only_level = Seeker.from_profile({"study_level": "bsc"})
        got = rerank(92, BASE, facts("KR", lang="ko", level="msc", level_sure=True), only_level)
        self.assertEqual(got.flags, ("niveau:trop-haut",))
        only_lang = Seeker.from_profile({"languages": ["en"]})
        self.assertEqual(
            rerank(92, BASE, facts("KR", lang="ko"), only_lang).flags, ("langue:non-parlée",)
        )

    def test_codes_are_cleaned(self) -> None:
        loose = Seeker.from_profile(
            {"work_countries": [" eu ", "ch"], "visa_countries": ["us"], "languages": ["FR", "En "]}
        )
        self.assertEqual(rerank(90, BASE, facts("IE", lang="en"), loose).score, 90)
        self.assertEqual(rerank(90, BASE, facts("US"), loose).flags, ("geo:visa",))


class ScoreBoundsTests(unittest.TestCase):
    def test_a_zero_stays_a_zero(self) -> None:
        got = rerank(0, "[écarté par règles] métier hors-sujet", facts("KR"), SEEKER)
        self.assertEqual((got.score, got.reason), (0, "[écarté par règles] métier hors-sujet"))

    def test_a_scored_offer_never_falls_to_zero(self) -> None:
        got = rerank(3, BASE, facts("KR", lang="ko", sponsor="refused"), SEEKER)
        self.assertEqual(got.score, 1)

    def test_the_interest_note_is_shown_when_the_score_moved(self) -> None:
        self.assertNotIn("intérêt 96", rerank(96, BASE, facts("US"), SEEKER).reason)
        self.assertNotIn("intérêt", rerank(90, BASE, facts("DE"), SEEKER).reason)

    def test_a_leading_marker_stays_in_front(self) -> None:
        # L'app et l'Inbox reconnaissent une note provisoire à ce préfixe.
        got = rerank(70, "[heuristique] stage confirmé", facts("US"), SEEKER)
        self.assertTrue(got.reason.startswith("[heuristique] États-Unis"), got.reason)
        self.assertTrue(got.reason.endswith("stage confirmé"))
        same = rerank(70, "[heuristique] stage confirmé", facts(), Seeker.from_profile({}))
        self.assertEqual(same.reason, "[heuristique] stage confirmé")

    def test_same_inputs_same_output(self) -> None:
        first = rerank(96, BASE, facts("US", lang="en"), SEEKER)
        self.assertEqual(first, rerank(96, BASE, facts("US", lang="en"), SEEKER))


class NoTextTests(unittest.TestCase):
    """Une annonce sans texte (reprise d'agrégateur) : le titre ne dit ni le niveau ni le
    reste. Signalée, un peu abaissée, jamais écartée."""

    def test_a_posting_without_its_text_is_flagged_and_moderately_lowered(self) -> None:
        got = rerank(95, BASE, facts("FR", no_text=True), SEEKER)
        self.assertEqual(got.score, 86)  # 95 × 0,90
        self.assertEqual(got.flags, ("niveau:à-vérifier",))
        self.assertIn("annonce sans texte : niveau non vérifié", got.reason)
        self.assertIn("intérêt 95", got.reason)

    def test_it_never_excludes(self) -> None:
        self.assertEqual(rerank(1, BASE, facts("FR", no_text=True), SEEKER).score, 1)
        self.assertGreater(rerank(60, BASE, facts("FR", no_text=True), SEEKER).score, 49)

    def test_a_level_read_in_the_title_is_judged_on_its_own(self) -> None:
        # « Stage de fin d'études » : le titre a parlé, la règle du niveau s'applique seule.
        got = rerank(90, BASE, facts("FR", no_text=True, level="msc"), SEEKER)
        self.assertEqual(got.flags, ("niveau:trop-haut",))
        self.assertNotIn("sans texte", got.reason)
        # « Bachelor Thesis » : le titre dit que le bachelor suffit (`level_open`).
        within = rerank(90, BASE, facts("FR", no_text=True, level_open=True), SEEKER)
        self.assertEqual((within.score, within.flags), (90, ()))

    def test_an_account_that_declared_no_level_is_not_concerned(self) -> None:
        nobody = Seeker.from_profile({"work_countries": ["EU"]})
        got = rerank(95, BASE, facts("FR", no_text=True), nobody)
        self.assertEqual((got.score, got.flags), (95, ()))

    def test_nothing_is_above_a_doctoral_account(self) -> None:
        doctor = Seeker.from_profile({**PROFILE, "study_level": "phd"})
        self.assertEqual(rerank(95, BASE, facts("FR", no_text=True), doctor).score, 95)

    def test_what_could_not_be_read_is_charged_once(self) -> None:
        # Langue devinée sur le titre ET niveau non vérifié : le même manque, pas de texte.
        got = rerank(90, BASE, facts("DE", no_text=True, lang="de", lang_sure=False), SEEKER)
        # Un seul facteur, le plus sévère des deux : 90 × 0,85 — ni × 0,90 × 0,85, ni × 0,90
        # (la langue incertaine pèserait alors moins qu'avant cette règle).
        self.assertEqual(got.score, 77)
        self.assertEqual(got.flags, ("niveau:à-vérifier", "langue:à-vérifier"))
        # Avec son texte, une langue incertaine garde son propre poids.
        read = rerank(90, BASE, facts("DE", lang="de", lang_sure=False), SEEKER)
        self.assertEqual((read.score, read.flags), (77, ("langue:à-vérifier",)))

    def test_it_adds_to_the_other_rules(self) -> None:
        # Sans texte ET sans mention de stage dans le titre : les deux doutes se cumulent.
        got = rerank(90, BASE, facts("FR", no_text=True, role="unmarked"), SEEKER)
        self.assertEqual(got.score, 41)  # 90 × 0,90 × 0,5
        self.assertEqual(got.flags, ("niveau:à-vérifier", "type:à-vérifier"))


class VersionTests(unittest.TestCase):
    def test_changes_with_what_the_rules_read(self) -> None:
        self.assertNotEqual(version(SEEKER), version(Seeker.from_profile({})))
        moved = Seeker.from_profile({**PROFILE, "visa_countries": ["US"]})
        self.assertNotEqual(version(SEEKER), version(moved))

    def test_does_not_depend_on_order_or_case(self) -> None:
        same = Seeker.from_profile(
            {
                "work_countries": ["ch", "EU"],
                "visa_countries": ["GB", "CA", "US"],
                "languages": ["EN", "fr"],
                "study_level": "bsc",
            }
        )
        self.assertEqual(version(SEEKER), version(same))
        self.assertTrue(version(SEEKER).startswith("rank-v9-"))

    def test_rank_v9_reads_hard_dates_and_contract_type(self) -> None:
        seeker = Seeker.from_profile({**PROFILE, "earliest_start": "2027-02"})
        hard = facts("IE", eligibility=[
            {"kind": "available_from", "quote": "must start January 15th 2027", "start": "2027-01"},
            {
                "kind": "contract_type",
                "quote": "Contrat de professionnalisation",
                "value": "work_study",
            },
        ])
        got = rerank(88, BASE, hard, seeker)
        self.assertIn("eligibilite:non", got.flags)
        self.assertIn("must start January 15th 2027", got.reason)
        self.assertTrue(version(seeker).startswith("rank-v9-"))

    def test_final_master_means_master_and_final_year(self) -> None:
        condition = [{
            "kind": "study_stage", "quote": "final year of a Master's degree",
            "value": "final_master",
        }]
        bachelor = Seeker.from_profile({**PROFILE, "study_year": 3})
        first_master = Seeker.from_profile({**PROFILE, "study_level": "msc", "study_year": 1})
        final_master = Seeker.from_profile({**PROFILE, "study_level": "msc", "study_year": 2})
        for seeker in (bachelor, first_master):
            self.assertIn(
                "eligibilite:non", rerank(88, BASE, facts(eligibility=condition), seeker).flags
            )
        self.assertIn(
            "eligibilite:ok", rerank(88, BASE, facts(eligibility=condition), final_master).flags
        )


if __name__ == "__main__":
    unittest.main()
