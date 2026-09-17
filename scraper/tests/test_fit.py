"""fit.py : éligibilité (administratif / calendaire) et écarts de compétences,
deux sorties séparées — jamais `score`. Cas de référence : l'annonce Sony."""

from __future__ import annotations

import json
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

    def test_verdict_is_blocking_for_two_independent_reasons(self) -> None:
        self.assertEqual(self.f.verdict, fit.BLOQUANT)
        blocking = [g for g in self.f.fit_gaps if g.bloquant]
        self.assertEqual({g.categorie for g in blocking}, {"niveau", "engagement"})
        level = next(g for g in blocking if g.categorie == "niveau")
        self.assertIn("master", level.exigence)
        self.assertIn("Currently pursuing an MSc degree", level.citation)
        eng = next(g for g in blocking if g.categorie == "engagement")
        self.assertIn("temps plein", eng.exigence)
        self.assertIn("6 mois", eng.exigence)
        self.assertIn("2026-10", eng.exigence)
        self.assertIn("should preferably start in October or November 2026", eng.citation)

    def test_enrollment_is_satisfied_not_blocking(self) -> None:
        enr = next(g for g in self.f.fit_gaps if g.categorie == "inscription")
        self.assertEqual(enr.statut, fit.ACQUIS)
        self.assertFalse(enr.bloquant)

    def test_cpp_and_computer_vision_are_missing_skills(self) -> None:
        by_name = {g.exigence: g for g in self.f.skill_gaps}
        self.assertEqual(by_name["C++"].statut, fit.MANQUANT)
        self.assertEqual(by_name["Computer Vision"].statut, fit.MANQUANT)
        self.assertEqual(by_name["Python"].statut, fit.ACQUIS)
        self.assertEqual(by_name["Machine Learning"].statut, fit.PARTIEL)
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
        self.assertEqual(fit.assess(req, ME, date(2026, 9, 17)).verdict, fit.BLOQUANT)
        self.assertEqual(fit.assess(req, ME, date(2027, 3, 1)).verdict, fit.OK)

    def test_full_time_summer_internship_is_ok(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 3, "quote": "3-month internship"},
            start_window={"value": "2027-06..2027-07", "quote": "starting June or July 2027"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.OK)
        self.assertEqual(f.fit_gaps[0].statut, fit.ACQUIS)

    def test_full_time_during_semester_blocks_even_if_short(self) -> None:
        req = _req(
            commitment={"value": "full_time", "quote": "full-time"},
            duration_months={"value": 2, "quote": "2 months"},
            start_window={"value": "2026-10", "quote": "start in October 2026"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.BLOQUANT)
        self.assertIn("assistanat", f.fit_gaps[0].note)

    def test_unknown_commitment_never_blocks(self) -> None:
        req = _req(
            duration_months={"value": 6, "quote": "6 months"},
            start_window={"value": "2026-10", "quote": "start in October 2026"},
        )
        f = fit.assess(req, ME, TODAY)
        self.assertEqual(f.verdict, fit.OK)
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

    def test_basics_only_is_partial(self) -> None:
        statut, note = self.prof.skill_status("machine learning")
        self.assertEqual(statut, fit.PARTIEL)
        self.assertIn("bases", note)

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
