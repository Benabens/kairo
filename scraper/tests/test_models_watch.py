"""Veille des modèles : que faire quand l'API Models annonce un modèle plus récent, et ce
que mesure l'évaluation courte. Aucun appel réel (clients simulés, échantillon du dépôt)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import models_watch
from scoring import llm

HAIKU_45 = {
    "id": "claude-haiku-4-5-20251001",
    "line": "haiku",
    "created_at": "2025-10-01T00:00:00Z",
}
HAIKU_55 = {"id": "claude-haiku-5-5", "line": "haiku", "created_at": "2026-10-07T00:00:00Z"}
HAIKU_6 = {"id": "claude-haiku-6", "line": "haiku", "created_at": "2027-03-01T00:00:00Z"}
OPUS_6 = {"id": "claude-opus-6", "line": "opus", "created_at": "2027-04-01T00:00:00Z"}


class DecideTests(unittest.TestCase):
    def test_nothing_newer_nothing_to_do(self) -> None:
        d = models_watch.decide("claude-haiku-5-5", [HAIKU_45, HAIKU_55, OPUS_6])
        self.assertEqual((d.action, d.candidate), ("none", None))

    def test_a_newer_model_with_a_known_price_is_evaluated(self) -> None:
        d = models_watch.decide("claude-haiku-4-5", [HAIKU_45, HAIKU_55])
        self.assertEqual((d.action, d.candidate), ("evaluate", "claude-haiku-5-5"))

    def test_a_newer_model_without_a_price_only_opens_an_issue(self) -> None:
        d = models_watch.decide("claude-haiku-5-5", [HAIKU_45, HAIKU_55, HAIKU_6])
        self.assertEqual((d.action, d.candidate), ("issue", "claude-haiku-6"))
        self.assertEqual(d.issue_title, "Nouveau modèle claude-haiku-6 : prix à renseigner")

    def test_the_api_listing_is_read_with_its_line(self) -> None:
        class Listed:  # ce que rend le SDK : attributs typés, `line` en champ supplémentaire
            def __init__(self, **kw):
                self.__dict__.update(kw)

        class Api:
            class models:  # noqa: N801
                @staticmethod
                def list(limit=1000):
                    return [Listed(**HAIKU_55, display_name="Claude Haiku 5.5", max_tokens=128000)]

        rows = models_watch.list_models(Api())
        self.assertEqual(rows, [{**HAIKU_55, "display_name": "Claude Haiku 5.5"}])


class Scripted(llm.LLMClient):
    """Client simulé : note chaque offre d'après son titre, avec un biais par modèle."""

    billed = True

    def __init__(self, model: str, shift: int, fail: bool = False) -> None:
        super().__init__(model, failure_mode="none")
        self.shift, self.fail = shift, fail

    def _complete(self, system, user, max_out):
        if self.fail:
            raise RuntimeError("API en panne")
        titles = [ln[7:] for ln in user.splitlines() if ln.startswith("Titre: ")]
        items = [
            {
                "i": i,
                "score": max(0, min(100, 30 + 5 * (len(t) % 12) + self.shift)),
                "reason": "r",
                "kind": "internship",
            }
            for i, t in enumerate(titles, start=1)
        ]
        return json.dumps({"items": items}), 0.001, 1000, 400


class EvaluateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.sample = models_watch.load_sample()

    def test_the_sample_in_the_repo_is_fifty_public_offers_and_nothing_personal(self) -> None:
        self.assertEqual(len(self.sample), 50)
        self.assertEqual(len({o["key"] for o in self.sample}), 50)
        for o in self.sample:
            self.assertEqual(set(o), {"key", "title", "company", "location", "kind", "description"})

    def test_identical_models_agree_completely(self) -> None:
        r = models_watch.evaluate(
            self.sample, Scripted("claude-haiku-4-5", 0), Scripted("claude-haiku-5-5", 0)
        )
        self.assertEqual((r.compared, r.mean_abs_diff, r.same_tier), (50, 0.0, 50))
        self.assertEqual((r.current.calls, r.candidate.calls), (3, 3))  # 50 offres = 3 lots de 20
        self.assertAlmostEqual(r.candidate.cost_usd, 0.003)

    def test_a_shifted_model_shows_in_the_numbers(self) -> None:
        r = models_watch.evaluate(
            self.sample, Scripted("claude-haiku-4-5", 0), Scripted("claude-haiku-5-5", 8)
        )
        self.assertEqual(r.mean_abs_diff, 8.0)
        self.assertEqual(r.within_10, 50)
        self.assertLess(r.same_tier, 50)  # des offres changent de palier (40 / 70)
        self.assertEqual(r.largest[0]["diff"], 8)

    def test_a_failing_candidate_is_reported_not_hidden(self) -> None:
        r = models_watch.evaluate(
            self.sample, Scripted("claude-haiku-4-5", 0), Scripted("claude-haiku-5-5", 0, fail=True)
        )
        self.assertEqual((r.compared, r.candidate.unscored), (0, 50))
        report = models_watch.render_report(r)
        self.assertIn("ne pas basculer", report)

    def test_an_incomplete_evaluation_never_becomes_a_switch_proposal(self) -> None:
        from unittest import mock

        with TemporaryDirectory() as tmp:
            table = Path(tmp) / "models.py"
            before = 'DEFAULT_MODEL = "claude-haiku-4-5"\nNOTES_KEPT_FROM: tuple[str, ...] = ()\n'
            table.write_text(before)
            clients = {
                "claude-haiku-4-5": Scripted("claude-haiku-4-5", 0),
                "claude-haiku-5-5": Scripted("claude-haiku-5-5", 0, fail=True),
            }
            with (
                mock.patch.object(models_watch, "MODELS_PATH", table),
                mock.patch.object(models_watch, "REPORT_DIR", Path(tmp)),
                mock.patch.object(models_watch.models, "DEFAULT_MODEL", "claude-haiku-4-5"),
                mock.patch.object(models_watch.llm, "SDKClient", side_effect=clients.get),
                self.assertRaises(SystemExit) as ctx,
            ):
                models_watch.cmd_evaluate("claude-haiku-5-5")
            self.assertEqual(ctx.exception.code, 1)
            self.assertEqual(table.read_text(), before)
            clients["claude-haiku-5-5"] = Scripted("claude-haiku-5-5", 0)
            with (
                mock.patch.object(models_watch, "MODELS_PATH", table),
                mock.patch.object(models_watch, "REPORT_DIR", Path(tmp)),
                mock.patch.object(models_watch.models, "DEFAULT_MODEL", "claude-haiku-4-5"),
                mock.patch.object(models_watch.llm, "SDKClient", side_effect=clients.get),
            ):
                models_watch.cmd_evaluate("claude-haiku-5-5")
            self.assertIn('DEFAULT_MODEL = "claude-haiku-5-5"\n', table.read_text())
            self.assertIn('"claude-haiku-4-5",', table.read_text())  # ses notes restent valables

    def test_report_states_agreement_cost_and_what_was_not_measured(self) -> None:
        r = models_watch.evaluate(
            self.sample, Scripted("claude-haiku-4-5", 0), Scripted("claude-haiku-5-5", 0)
        )
        report = models_watch.render_report(r)
        for needle in ("claude-haiku-4-5", "claude-haiku-5-5", "50 / 50", "0,0030 $"):
            self.assertIn(needle, report)
        self.assertIn("échantillon figé", report)
        self.assertNotIn("fois", report)  # même coût des deux côtés : aucun ratio annoncé

    def test_report_says_cheaper_or_dearer_never_a_ratio_below_one(self) -> None:
        r = models_watch.evaluate(
            self.sample, Scripted("claude-haiku-4-5", 0), Scripted("claude-haiku-5-5", 0)
        )
        r.candidate.cost_usd = 0.0003
        self.assertIn("10,0 fois moins cher", models_watch.render_report(r))
        r.candidate.cost_usd = 0.006
        self.assertIn("2,0 fois plus cher", models_watch.render_report(r))


class SwitchTests(unittest.TestCase):
    TABLE = (
        'X = 1\nDEFAULT_MODEL = "claude-haiku-5-5"\n'
        'NOTES_KEPT_FROM: tuple[str, ...] = ("claude-haiku-4-5",)\nY = "claude-haiku-5-5"\n'
    )

    def _switch(self, model: str, **kw) -> str:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "models.py"
            path.write_text(self.TABLE)
            models_watch.set_default_model(path, model, **kw)
            return path.read_text()

    def test_the_switch_changes_the_default_and_keeps_the_notes_of_the_old_model(self) -> None:
        # Décision de Ben (08/10) : la bascule ne renote rien par défaut.
        self.assertEqual(
            self._switch("claude-haiku-6"),
            'X = 1\nDEFAULT_MODEL = "claude-haiku-6"\n'
            "NOTES_KEPT_FROM: tuple[str, ...] = (\n"
            '    "claude-haiku-5-5",\n    "claude-haiku-4-5",\n)\nY = "claude-haiku-5-5"\n',
        )

    def test_renoting_everything_is_an_explicit_option(self) -> None:
        text = self._switch("claude-haiku-6", keep_notes=False)
        self.assertIn('DEFAULT_MODEL = "claude-haiku-6"', text)
        self.assertIn("NOTES_KEPT_FROM: tuple[str, ...] = ()\n", text)

    def test_the_real_table_can_be_switched_and_still_loads(self) -> None:
        import importlib.util
        import sys

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "models_switched.py"
            path.write_text(models_watch.MODELS_PATH.read_text(encoding="utf-8"))
            models_watch.set_default_model(path, "claude-sonnet-5-5")
            spec = importlib.util.spec_from_file_location("models_switched", path)
            switched = importlib.util.module_from_spec(spec)
            sys.modules["models_switched"] = switched  # exigé par les dataclasses à slots
            try:
                spec.loader.exec_module(switched)
            finally:
                del sys.modules["models_switched"]
        self.assertEqual(switched.DEFAULT_MODEL, "claude-sonnet-5-5")
        self.assertEqual(switched.NOTES_KEPT_FROM[0], models_watch.models.DEFAULT_MODEL)
        self.assertIn("claude-haiku-4-5", switched.NOTES_KEPT_FROM)

    def test_an_identifier_that_is_not_an_identifier_is_refused(self) -> None:
        with self.assertRaises(ValueError):
            self._switch('x"; import os')


if __name__ == "__main__":
    unittest.main()
