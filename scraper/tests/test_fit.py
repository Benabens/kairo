"""fit.py : éligibilité (administratif / calendaire) et écarts de compétences,
deux sorties séparées — jamais `score`. Cas de référence : l'annonce Sony."""

from __future__ import annotations

import json
import re
import unittest
from datetime import date
from pathlib import Path

import fit

FIXTURES = Path(__file__).parent / "fixtures"
TODAY = date(2026, 9, 17)
SONY = json.loads((FIXTURES / "sony_requirements.json").read_text(encoding="utf-8"))
ME = fit.load_me()


def _req(**kw) -> dict:
    return kw


class SonyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.f = fit.assess(SONY, ME, TODAY)

    def test_verdict_is_at_risk_master_and_early_start_are_negotiable(self) -> None:
        # Trois niveaux (27/09) : master requis et début un peu tôt = À RISQUE, il postule
        # quand même.
        self.assertEqual(self.f.verdict, fit.A_RISQUE)
        self.assertEqual(fit.blocking_reasons(self.f.fit_gaps), [])  # rien de hors cible
        level = next(g for g in self.f.fit_gaps if g.categorie == "niveau")
        self.assertEqual(level.niveau, fit.A_RISQUE)
        self.assertIn("Currently pursuing an MSc degree", level.citation)
        # Le début octobre 2026 (3 mois avant 2027-02) : un peu tôt, négociable.
        eng = next(g for g in self.f.fit_gaps if g.categorie == "engagement")
        self.assertEqual(eng.niveau, fit.A_RISQUE)
        self.assertTrue(eng.preavis)  # dérivé, lecteurs historiques
        self.assertFalse(eng.bloquant)
        self.assertIn("temps plein", eng.exigence)
        self.assertIn("6 mois", eng.exigence)
        self.assertIn("2026-10", eng.exigence)
        self.assertIn("négocier", eng.note)
        self.assertIn("should preferably start in October or November 2026", eng.citation)
        self.assertEqual(
            fit.risk_reasons(self.f.fit_gaps), ["Niveau d'études : master minimum", eng.exigence]
        )

    def test_enrollment_is_satisfied_not_blocking(self) -> None:
        enr = next(g for g in self.f.fit_gaps if g.categorie == "inscription")
        self.assertEqual(enr.statut, fit.ACQUIS)
        self.assertFalse(enr.bloquant)

    def test_cpp_and_computer_vision_are_missing_skills(self) -> None:
        by_name = {g.exigence: g for g in self.f.skill_gaps}
        self.assertEqual(by_name["C++"].statut, fit.MANQUANT)
        self.assertEqual(by_name["Computer Vision"].statut, fit.MANQUANT)
        self.assertEqual(by_name["Python"].statut, fit.ACQUIS)
        # Domaine académique couvert par le cursus (CS-233) : acquis, avec le cours en note.
        self.assertEqual(by_name["Machine Learning"].statut, fit.ACQUIS)
        self.assertIn("CS-233", by_name["Machine Learning"].note)
        self.assertIn(
            "Proficiency in programming languages such as Python, C++", by_name["C++"].citation
        )
        # Les compétences ne pèsent JAMAIS sur l'éligibilité.
        self.assertFalse(any(g.bloquant for g in self.f.skill_gaps))
        self.assertTrue(
            all(
                g.categorie not in ("niveau", "engagement", "inscription")
                for g in self.f.skill_gaps
            )
        )

    def test_transcript_gap_is_visible(self) -> None:
        docs = [g for g in self.f.skill_gaps if g.categorie == "document"]
        transcript = next(g for g in docs if "transcript" in g.exigence.lower())
        self.assertEqual(transcript.statut, fit.MANQUANT)
        self.assertIn("EPFL", transcript.note)

    def test_columns_never_touch_score(self) -> None:
        cols = self.f.to_columns()
        self.assertEqual(set(cols), {"fit_verdict", "fit_gaps", "skill_gaps"})
        self.assertNotIn("score", json.dumps(cols))


class EligibilityRulesTests(unittest.TestCase):
    def test_no_requirements_is_ok_with_nothing_to_say(self) -> None:
        f = fit.assess({}, ME, TODAY)
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual(f.fit_gaps, [])
        self.assertEqual(f.skill_gaps, [])

    def test_bachelor_requirement_is_fine(self) -> None:
        f = fit.assess(
            _req(study_level={"min": "bsc", "quote": "Bachelor students welcome"}), ME, TODAY
        )
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual(f.fit_gaps[0].statut, fit.ACQUIS)

    def test_phd_requirement_blocks(self) -> None:
        f = fit.assess(_req(study_level={"min": "phd", "quote": "PhD students only"}), ME, TODAY)
        self.assertEqual(f.verdict, fit.BLOQUANT)

    def test_final_year_bachelor_depends_on_the_date(self) -> None:
        req = _req(study_level={"min": "bsc_final", "quote": "final-year bachelor students"})
        self.assertEqual(fit.assess(req, ME, date(2026, 9, 17)).verdict, fit.A_RISQUE)
        self.assertEqual(fit.assess(req, ME, date(2027, 3, 1)).verdict, fit.OK)

    def test_phd_or_equivalent_is_negotiable(self) -> None:
        req = _req(study_level={"min": "phd", "quote": "PhD or equivalent experience"})
        self.assertEqual(fit.assess(req, ME, TODAY).verdict, fit.A_RISQUE)
        req = _req(study_level={"min": "phd", "quote": "PhD required"})
        self.assertEqual(fit.assess(req, ME, TODAY).verdict, fit.HORS_CIBLE)

    def test_full_time_from_february_2027_is_fine_even_during_a_semester(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 6, "quote": "6-month internship"},
            start_window={"value": "2027-02..2027-03", "quote": "starting February or March 2027"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual(f.fit_gaps[0].statut, fit.ACQUIS)
        self.assertIn("libérant un semestre", f.fit_gaps[0].note)

    def test_full_time_starting_before_february_2027_is_a_notice_block(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 2, "quote": "2 months"},
            start_window={"value": "2026-10", "quote": "start in October 2026"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.A_RISQUE)  # avant 2027-02 : un peu tôt, négociable
        self.assertEqual(f.fit_gaps[0].niveau, fit.A_RISQUE)
        self.assertIn("assistanat", f.fit_gaps[0].note)
        self.assertEqual(fit.blocking_reasons(f.fit_gaps), [])

    def test_a_window_already_gone_is_out_of_scope(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            start_window={"value": "2026-01..2026-03", "quote": "January to March 2026"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.HORS_CIBLE)
        self.assertIn("impossible", f.fit_gaps[0].note)

    def test_window_straddling_february_2027_is_playable(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            start_window={"value": "2027-01..2027-03", "quote": "January to March 2027"},
        )
        self.assertEqual(fit.assess(req, ME, TODAY).verdict, fit.OK)

    def test_more_than_a_semester_is_to_check_not_blocking(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 12, "quote": "12-month placement"},
            start_window={"value": "2027-07", "quote": "from July 2027"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.A_RISQUE)  # durée discutable : à négocier
        self.assertEqual(f.fit_gaps[0].statut, fit.PARTIEL)
        self.assertIn("semestre libérable", f.fit_gaps[0].note)

    def test_unknown_commitment_never_blocks(self) -> None:
        req = _req(
            duration_months={"value": 6, "quote": "6 months"},
            start_window={"value": "2026-10", "quote": "start in October 2026"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.A_RISQUE)  # calendrier discutable, jamais hors cible
        self.assertEqual(f.fit_gaps[0].statut, fit.PARTIEL)
        self.assertIn("temps plein non précisé", f.fit_gaps[0].note)

    def test_part_time_is_always_fine(self) -> None:
        req = _req(commitment={"value": "part_time", "quote": "part-time, 2 days a week"})
        self.assertEqual(fit.assess(req, ME, TODAY).fit_gaps[0].statut, fit.ACQUIS)

    def test_enrollment_impossible_blocks(self) -> None:
        me = {**ME, "identity": {**ME["identity"], "enrolled": False}}
        req = _req(enrollment_required={"value": True, "quote": "must be enrolled"})
        self.assertEqual(fit.assess(req, me, TODAY).verdict, fit.BLOQUANT)


class SkillMatchingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.prof = fit.Profile(ME)

    def test_aliases_and_case(self) -> None:
        self.assertEqual(self.prof.skill_status("PYTHON")[0], fit.ACQUIS)
        self.assertEqual(self.prof.skill_status("version control (git)")[0], fit.ACQUIS)
        self.assertEqual(self.prof.skill_status("cpp")[0], fit.MANQUANT)
        self.assertEqual(self.prof.skill_status("PyTorch")[0], fit.MANQUANT)

    def test_academic_domains_are_covered_by_the_curriculum(self) -> None:
        self.assertEqual(self.prof.domain_status("Computer Science")[0], fit.ACQUIS)
        self.assertEqual(
            self.prof.domain_status("degree in Computer Science or related")[0], fit.ACQUIS
        )
        self.assertEqual(self.prof.domain_status("data structures or algorithms")[0], fit.ACQUIS)
        self.assertEqual(self.prof.domain_status("Mathematics")[0], fit.ACQUIS)
        self.assertEqual(self.prof.domain_status("software development")[0], fit.ACQUIS)
        statut, note = self.prof.domain_status("Statistics")
        self.assertEqual(statut, fit.EN_COURS)
        self.assertIn("MATH-232", note)
        statut, note = self.prof.domain_status("Cybersecurity")
        self.assertEqual(statut, fit.AU_PROGRAMME)
        self.assertIn("COM-301", note)
        statut, note = self.prof.domain_status("Signal processing")
        self.assertEqual(statut, fit.AU_PROGRAMME)
        self.assertIn("non suivi", note)

    def test_technologies_are_never_requalified_by_a_covered_domain(self) -> None:
        for tech in (
            "SQL",
            "Javascript",
            "Go",
            "AWS",
            "React",
            "TypeScript",
            "Power BI",
            "C#",
            "R",
        ):
            self.assertEqual(self.prof.domain_status(tech)[0], fit.MANQUANT, tech)
        # Un mot seul d'un cours ne contamine pas une exigence qui le contient.
        self.assertEqual(self.prof.domain_status("Cloud Architecture")[0], fit.MANQUANT)
        self.assertEqual(self.prof.domain_status("consumer electronics")[0], fit.MANQUANT)
        self.assertEqual(self.prof.domain_status("computer architecture")[0], fit.EN_COURS)
        # Une techno filée dans `tools` ne cherche pas de phrase académique.
        self.assertEqual(
            self.prof.domain_status("Web Application Development", phrase=False)[0], fit.MANQUANT
        )

    def test_compound_requirement(self) -> None:
        self.assertEqual(self.prof.skill_status("Python/Java")[0], fit.ACQUIS)
        self.assertEqual(self.prof.skill_status("C/C++")[0], fit.PARTIEL)
        self.assertEqual(self.prof.skill_status("Rust or Go")[0], fit.MANQUANT)

    def test_unknown_skill_is_missing_but_flagged_as_absent_from_me(self) -> None:
        statut, note = self.prof.skill_status("Mendix")
        self.assertEqual(statut, fit.MANQUANT)
        self.assertIn("me.yaml", note)

    def test_spoken_languages(self) -> None:
        self.assertEqual(self.prof.spoken_status("English")[0], fit.ACQUIS)
        self.assertEqual(self.prof.spoken_status("Spanish")[0], fit.PARTIEL)
        self.assertEqual(self.prof.spoken_status("Dutch")[0], fit.MANQUANT)

    def test_spoken_language_filed_as_programming_language_is_rerouted(self) -> None:
        req = _req(
            languages=[{"name": "Dutch", "hard": True, "quote": "Je spreekt vloeiend Nederlands"}]
        )
        g = fit.assess(req, ME, TODAY).skill_gaps[0]
        self.assertEqual(g.categorie, "langue")
        self.assertEqual(g.statut, fit.MANQUANT)
        self.assertTrue(g.dur)

    def test_soft_language_requirement_is_not_hard(self) -> None:
        req = _req(
            spoken_languages=[{"name": "German", "level": "is a plus", "quote": "German is a plus"}]
        )
        g = fit.assess(req, ME, TODAY).skill_gaps[0]
        self.assertFalse(g.dur)
        self.assertEqual(g.statut, fit.MANQUANT)

    def test_documents(self) -> None:
        self.assertEqual(fit.doc_kind("Academic transcripts"), "transcript")
        self.assertEqual(fit.doc_kind("Current CV/Resume"), "cv")
        self.assertEqual(fit.doc_kind("Cover letter"), "cover_letter")
        self.assertEqual(self.prof.document_status("transcript")[0], fit.MANQUANT)


class WindowTests(unittest.TestCase):
    def test_parse_window(self) -> None:
        self.assertEqual(fit.parse_window("2026-10..2026-11"), ((2026, 10), (2026, 11)))
        self.assertEqual(fit.parse_window("2027-06"), ((2027, 6), (2027, 6)))
        self.assertIsNone(fit.parse_window("2026-13"))
        self.assertIsNone(fit.parse_window("2026-11..2026-10"))
        self.assertIsNone(fit.parse_window(None))
        self.assertIsNone(fit.parse_window("Q4 2026"))


class DegreeCountryAndVisaTests(unittest.TestCase):
    """26/09 : pays du diplôme exigé (Google New York / Toronto) et droit au travail."""

    def test_degree_program_in_another_country_is_blocking(self) -> None:
        f = fit.assess(
            _req(degree_country={"value": "US", "quote": "pursuing a degree program in the US"}),
            ME,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.BLOQUANT)
        g = next(g for g in f.fit_gaps if g.categorie == "pays")
        self.assertTrue(g.bloquant)
        self.assertIn("États-Unis", g.exigence)
        self.assertIn("Suisse", g.note)
        self.assertEqual(g.citation, "pursuing a degree program in the US")

    def test_degree_program_in_switzerland_is_fine(self) -> None:
        f = fit.assess(
            _req(degree_country={"value": "CH", "quote": "enrolled at a Swiss university"}),
            ME,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual(next(g for g in f.fit_gaps if g.categorie == "pays").statut, fit.ACQUIS)

    def test_visa_sponsorship_offered_is_not_blocking(self) -> None:
        f = fit.assess(
            _req(
                work_authorization={
                    "value": "sponsorship_available",
                    "country": "GB",
                    "quote": "will provide a skilled worker visa",
                }
            ),
            ME,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.OK)
        g = next(g for g in f.fit_gaps if g.categorie == "visa")
        self.assertFalse(g.bloquant)
        self.assertIn("sponsoring", g.exigence)

    def test_work_authorization_without_sponsorship_is_a_risk_never_out_of_scope(self) -> None:
        me = dict(ME, work_rights=[])
        f = fit.assess(
            _req(
                work_authorization={
                    "value": "required_no_sponsorship",
                    "country": "US",
                    "quote": "must be authorized to work in the United States; we will not sponsor",
                }
            ),
            me,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.A_RISQUE)  # le visa ne bloque JAMAIS (27/09)
        g = next(g for g in f.fit_gaps if g.categorie == "visa")
        self.assertEqual(g.niveau, fit.A_RISQUE)
        self.assertFalse(g.bloquant)
        self.assertIn("États-Unis", g.exigence)

    def test_work_authorization_is_fine_where_the_right_is_acquired(self) -> None:
        me = dict(ME, work_rights=["CH"])
        f = fit.assess(
            _req(
                work_authorization={
                    "value": "required_no_sponsorship",
                    "country": "CH",
                    "quote": "must hold a valid Swiss work permit",
                }
            ),
            me,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.OK)


class CitationGuardTests(unittest.TestCase):
    """« located in Canada for the duration » n'est ni un pays de diplôme ni un droit au travail."""

    def test_location_only_quotes_are_ignored(self) -> None:
        f = fit.assess(
            _req(
                degree_country={
                    "value": "CA",
                    "quote": "you are located in Canada for the duration",
                },
                work_authorization={
                    "value": "required_no_sponsorship",
                    "country": "CA",
                    "quote": "you are located in Canada for the duration",
                },
            ),
            ME,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual([g for g in f.fit_gaps if g.categorie in ("pays", "visa")], [])

    def test_google_no_sponsorship_sentence_is_a_risk(self) -> None:
        f = fit.assess(
            _req(
                work_authorization={
                    "value": "required_no_sponsorship",
                    "country": None,
                    "quote": "will not be eligible for immigration sponsorship",
                }
            ),
            ME,
            TODAY,
        )
        self.assertEqual(f.verdict, fit.A_RISQUE)

    def test_meta_authorization_to_obtain_is_not_a_sponsorship_refusal(self) -> None:
        quote = (
            "Must obtain work authorization in country of employment at the time of hire, "
            "and maintain ongoing work authorization during employment"
        )
        self.assertFalse(fit.no_sponsorship_cited(quote))
        f = fit.assess(
            _req(
                work_authorization={
                    "value": "required_no_sponsorship",
                    "country": "US",
                    "quote": quote,
                }
            ),
            ME,
            TODAY,
        )
        self.assertEqual([g for g in f.fit_gaps if g.categorie == "visa"], [])

    def test_explicit_sponsorship_refusals_still_count(self) -> None:
        for quote in (
            "We do not sponsor visas",
            "Candidates must already have work authorization",
            "Candidates must have authorization to work in the US",
        ):
            with self.subTest(quote=quote):
                self.assertTrue(fit.no_sponsorship_cited(quote))


class VisaNeverOutOfScopeTests(unittest.TestCase):
    """Verrou (Ben, 27/09) : un droit au travail / visa, US compris, n'écarte JAMAIS une offre."""

    def test_us_authorization_without_sponsorship_is_a_risk_never_hors_cible(self) -> None:
        req = _req(
            work_authorization={
                "value": "required_no_sponsorship",
                "country": "US",
                "quote": "must be authorized to work in the United States without sponsorship",
            }
        )
        for me in (ME, dict(ME, work_rights=[]), dict(ME, work_rights=["CH"])):
            f = fit.assess(req, me, TODAY)
            self.assertEqual(f.verdict, fit.A_RISQUE)
            g = next(g for g in f.fit_gaps if g.categorie == "visa")
            self.assertEqual(g.niveau, fit.A_RISQUE)
            self.assertFalse(g.bloquant)
            self.assertIn("sponsoring", g.exigence.lower() + g.note.lower())
            self.assertEqual(fit.blocking_reasons(f.fit_gaps), [])


class WorkRightsTests(unittest.TestCase):
    """Ben est citoyen français (28/09) : UE / EEE et Suisse acquis, US et UK non."""

    def _req(self, country: str) -> dict:
        return _req(
            work_authorization={
                "value": "required_no_sponsorship",
                "country": country,
                "quote": "must have the right to work without sponsorship",
            }
        )

    def test_eu_and_switzerland_are_fine_us_and_uk_are_a_risk_never_out_of_scope(self) -> None:
        me = dict(ME, work_rights=["EU", "CH"])
        for c in ("FR", "DE", "NL", "IE", "CH"):
            self.assertEqual(fit.assess(self._req(c), me, TODAY).verdict, fit.OK, c)
        for c in ("US", "GB"):
            f = fit.assess(self._req(c), me, TODAY)
            self.assertEqual(f.verdict, fit.A_RISQUE, c)
            self.assertEqual(fit.blocking_reasons(f.fit_gaps), [])
        self.assertEqual(fit.load_me().get("work_rights"), ["EU", "CH"])


class AccountProfileTests(unittest.TestCase):
    """Le profil d'éligibilité d'un compte qui n'est pas le propriétaire vient de ce qu'il a
    déclaré dans l'app (`profile`), jamais du fichier local `me.yaml`. Ce qu'il n'a pas
    déclaré est inconnu : aucune exigence n'est jugée contre une valeur supposée."""

    ROW = {
        "study_level": "msc",
        "earliest_start": "2027-02",
        "max_full_time_months": 6,
        "work_countries": ["EU", "CH"],
        "languages": ["fr", "en"],
    }

    def test_what_the_account_declared_is_what_is_judged(self) -> None:
        me = fit.me_from_profile(self.ROW)
        req = _req(
            study_level={"min": "phd", "quote": "PhD required"},
            work_authorization={
                "value": "required_no_sponsorship",
                "quote": "We are unable to sponsor visas for this role",
                "country": "DE",
            },
            spoken_languages=[{"name": "German", "level": "fluent", "quote": "fluent German"}],
        )
        f = fit.assess(req, me, TODAY)
        self.assertEqual(f.verdict, fit.HORS_CIBLE)
        by = {g.categorie: g for g in f.fit_gaps}
        self.assertEqual((by["niveau"].niveau, by["niveau"].note), (fit.HORS_CIBLE, "toi : master"))
        self.assertEqual(by["visa"].niveau, fit.OK)  # l'Allemagne est dans « UE + EEE »
        self.assertEqual(
            [(g.exigence, g.statut) for g in f.skill_gaps], [("German (fluent)", fit.MANQUANT)]
        )
        french = _req(spoken_languages=[{"name": "French", "level": "fluent", "quote": "French"}])
        self.assertEqual(fit.assess(french, me, TODAY).skill_gaps[0].statut, fit.ACQUIS)
        master = _req(study_level={"min": "msc", "quote": "Master's students"})
        self.assertEqual(fit.assess(master, me, TODAY).verdict, fit.OK)
        bachelor = fit.me_from_profile({**self.ROW, "study_level": "bsc"})
        self.assertEqual(fit.assess(master, bachelor, TODAY).verdict, fit.A_RISQUE)

    def test_nothing_declared_means_nothing_assumed(self) -> None:
        blank = fit.me_from_profile({})
        req = _req(
            study_level={"min": "msc", "quote": "Master's students"},
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 12, "quote": "12-month placement"},
            languages=[{"name": "Python", "hard": True, "quote": "strong Python"}],
            documents=["Transcript"],
        )
        f = fit.assess(req, blank, TODAY)
        # Ni niveau supposé (« bachelor »), ni durée maximale supposée (6 mois), ni
        # compétences « manquantes » pour quelqu'un dont on ne sait rien.
        self.assertEqual(f.verdict, fit.OK)
        self.assertNotIn("niveau", [g.categorie for g in f.fit_gaps])
        self.assertEqual(f.skill_gaps, [])
        self.assertEqual(fit.me_from_profile(None), blank)

    def test_a_declared_limit_is_applied_in_neutral_words(self) -> None:
        me = fit.me_from_profile(self.ROW)
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 12, "quote": "12-month placement"},
            start_window={"value": "2027-07", "quote": "from July 2027"},
        )
        f = fit.assess(req, me, TODAY)
        self.assertEqual(f.verdict, fit.A_RISQUE)
        self.assertEqual(f.fit_gaps[0].note, "12 mois > 6 (ta durée maximale) : à vérifier")
        early = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            start_window={"value": "2026-10", "quote": "start in October 2026"},
        )
        note = fit.assess(early, me, TODAY).fit_gaps[0].note
        self.assertIn("avant 2027-02", note)
        for owner_only in ("semestre", "me.yaml", "assistanat"):
            self.assertNotIn(owner_only, note)
        fine = _req(commitment={"value": "full_time", "quote": "full-time"})
        self.assertNotIn("semestre", fit.assess(fine, me, TODAY).fit_gaps[0].note)

    def test_an_unknown_enrolment_country_is_a_risk_not_a_verdict(self) -> None:
        req = _req(
            degree_country={"value": "US", "quote": "enrolled in a degree program in the US"}
        )
        f = fit.assess(req, fit.me_from_profile(self.ROW), TODAY)
        self.assertEqual(f.verdict, fit.A_RISQUE)
        self.assertEqual(f.fit_gaps[0].note, "toi : pays d'inscription non renseigné")

    def test_enrolment_part_time_and_every_language_the_app_offers(self) -> None:
        # L'app ne demande ni l'inscription à l'université ni le temps partiel : ni « inscrit
        # en continu » ni « temps partiel possible toute l'année » ne sont affirmés. Et une
        # langue déclarée dans l'app est reconnue, quelle qu'elle soit parmi celles proposées.
        me = fit.me_from_profile({**self.ROW, "languages": ["sv", "ko", "fr"]})
        req = _req(
            enrollment_required={"value": True, "quote": "must be enrolled at a university"},
            commitment={"value": "part_time", "quote": "20 hours per week"},
            languages=[{"name": "Korean", "hard": True, "quote": "Korean speaker"}],
            spoken_languages=[
                {"name": "Swedish", "level": "fluent", "quote": "fluent Swedish"},
                {"name": "Suédois", "level": "", "quote": "suédois courant"},
                {"name": "German", "level": "", "quote": "German"},
                {"name": "Klingon", "level": "", "quote": "Klingon"},
            ],
        )
        f = fit.assess(req, me, TODAY)
        self.assertEqual(f.verdict, fit.OK)
        self.assertNotIn("inscription", [g.categorie for g in f.fit_gaps])
        engagement = next(g for g in f.fit_gaps if g.categorie == "engagement")
        self.assertEqual((engagement.statut, engagement.niveau), (fit.PARTIEL, fit.OK))
        self.assertNotIn("toute l'année", engagement.note)
        self.assertEqual(
            {g.exigence: g.statut for g in f.skill_gaps},
            {
                "Korean": fit.ACQUIS,
                "Swedish (fluent)": fit.ACQUIS,
                "Suédois": fit.ACQUIS,
                "German": fit.MANQUANT,  # une langue connue qu'il n'a pas déclarée
                # « Klingon » : langue que l'app ne propose pas, donc ni acquise ni manquante.
            },
        )
        # Toute langue que l'app propose a son nom ici : la liste est lue dans le générateur de
        # l'app, pour que l'une ne change pas sans l'autre.
        generator = Path(__file__).resolve().parents[2] / "app/scripts/gen-places.mjs"
        block = re.search(r"const LANGUAGES = \[(.*?)\];", generator.read_text("utf-8"), re.S)
        offered = sorted(re.findall(r'"([a-z]{2,3})"', block.group(1)))
        self.assertGreaterEqual(len(offered), 40)
        self.assertEqual(sorted(set(fit.LANGUAGE_CODES.values())), offered)

    def test_the_owner_file_is_read_as_before(self) -> None:
        self.assertEqual(fit.Profile(ME).level, "bsc")
        self.assertEqual(fit.Profile({}).level, "bsc")  # fichier incomplet : tolérance d'avant
        self.assertEqual(fit.Profile({}).max_full_time_months, 6)
