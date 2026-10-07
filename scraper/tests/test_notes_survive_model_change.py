"""Décision de Ben du 08/10/2026 : changer de modèle ne périme PAS une note existante. Seuls
un profil modifié ou un barème changé le font ; les nouvelles notes portent la version du
modèle qui les a produites (la version dit donc quel modèle a noté)."""

from __future__ import annotations

import os
import unittest
from datetime import date
from unittest import mock

import account_score
from rescore import stale_filter
from scoring import account, models
from scoring.version import score_versions, still_valid_versions
from tests.fakes import FakeDb
from tests.test_account_scoring import PROFILE_ROW, ScriptedClient, offer

OLD, NEW = "claude-haiku-4-5", "claude-haiku-5-5"
PROFILE = {"headline": "Stage quant", "keywords": ["quant"], "domains": ["finance"]}


class KeptModelsTests(unittest.TestCase):
    def test_notes_of_the_previous_model_stand_under_the_new_one(self) -> None:
        self.assertIn(OLD, models.models_whose_notes_stand(NEW))
        self.assertEqual(models.models_whose_notes_stand(NEW)[0], NEW)  # le courant d'abord

    def test_the_explicit_option_brings_back_a_full_renotation(self) -> None:
        with mock.patch.dict(os.environ, {"KAIRO_RENOTE_ON_MODEL_CHANGE": "1"}):
            self.assertEqual(models.models_whose_notes_stand(NEW), (NEW,))


class OwnerVersionTests(unittest.TestCase):
    def test_a_note_made_by_the_old_model_is_not_stale_and_new_notes_say_who_made_them(self):
        current = score_versions(PROFILE, NEW, "llm")
        old = score_versions(PROFILE, OLD, "llm")
        self.assertNotEqual(current["internship"], old["internship"])  # la version dit le modèle
        kept = still_valid_versions(PROFILE, NEW, "llm")
        for space in ("internship", "job", "program"):
            self.assertIn(old[space], kept[space])
            self.assertNotIn(current[space], kept[space])

    def test_a_changed_profile_or_scale_still_makes_every_note_stale(self) -> None:
        old = score_versions(PROFILE, OLD, "llm")
        changed = PROFILE | {"headline": "Stage ML"}
        now_valid = still_valid_versions(changed, NEW, "llm")
        current = score_versions(changed, NEW, "llm")
        for space, version in old.items():
            self.assertNotIn(version, now_valid[space] | {current[space]})

    def test_the_stale_filter_spares_every_version_that_still_stands(self) -> None:
        versions = {"internship": "v2-new", "job": "v3-new", "program": "v2-new"}
        kept = {"internship": {"v2-old"}, "job": {"v3-old"}, "program": {"v2-old"}}
        self.assertEqual(
            stale_filter(versions, "job", kept),
            "score_version.is.null,score_version.not.in.(v3-new,v3-old)",
        )
        self.assertEqual(
            stale_filter(versions, None, kept),
            "score_version.is.null,"
            "and(space.eq.internship,score_version.not.in.(v2-new,v2-old)),"
            "and(space.eq.job,score_version.not.in.(v3-new,v3-old)),"
            "and(space.eq.program,score_version.not.in.(v2-new,v2-old))",
        )
        # Sans version gardée : le filtre d'avant, à l'identique.
        self.assertEqual(
            stale_filter(versions, "job"), "score_version.is.null,score_version.neq.v3-new"
        )


class DailyScanTests(unittest.TestCase):
    def test_the_daily_scan_reuses_a_note_made_by_the_previous_model(self) -> None:
        import score

        accepted = score.reusable_versions(PROFILE, NEW, with_mock=False)
        self.assertLessEqual(set(score_versions(PROFILE, NEW, "llm").values()), accepted)
        self.assertLessEqual(set(score_versions(PROFILE, OLD, "llm").values()), accepted)
        self.assertFalse(set(score_versions(PROFILE, NEW, "mock").values()) & accepted)
        changed = PROFILE | {"keywords": ["ml"]}
        self.assertFalse(set(score_versions(changed, OLD, "llm").values()) & accepted)


class AccountTests(unittest.TestCase):
    def _run(self, offers):
        db = FakeDb({"profile": [dict(PROFILE_ROW)], "my_opportunity": offers})
        client = ScriptedClient()
        client.model = NEW
        written: list[dict] = []
        report = account_score.run(
            db, client, "u1", 10, lambda _u, rows: written.extend(rows),
            today=date(2026, 10, 8), log=lambda _m: None,
        )  # fmt: skip
        return report, written

    def test_switching_model_does_not_pay_again_for_notes_already_made(self) -> None:
        profile = account.profile_from_row(PROFILE_ROW)
        offers = [
            offer(1, "Data Intern", score_version=account.score_version(profile, OLD)),
            offer(2, "Data Intern", score_version=account.score_version(profile, NEW)),
            offer(3, "Data Intern", score_version="account-v0-llm-ancien-bareme"),
            offer(4, "Data Intern"),
        ]
        report, written = self._run(offers)
        self.assertEqual(sorted(r["opportunity_id"] for r in written), ["o3", "o4"])
        self.assertEqual(
            {r["score_version"] for r in written}, {account.score_version(profile, NEW)}
        )

    def test_with_the_explicit_option_the_old_model_notes_are_redone(self) -> None:
        profile = account.profile_from_row(PROFILE_ROW)
        offers = [offer(1, "Data Intern", score_version=account.score_version(profile, OLD))]
        with mock.patch.dict(os.environ, {"KAIRO_RENOTE_ON_MODEL_CHANGE": "1"}):
            _report, written = self._run(offers)
        self.assertEqual([r["opportunity_id"] for r in written], ["o1"])


if __name__ == "__main__":
    unittest.main()
