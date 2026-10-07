"""Table des modèles : prix, paliers, refus d'un modèle inconnu, modèle plus récent d'une
même ligne. Les montants attendus sont recalculés à la main depuis la grille publique
d'Anthropic lue le 08/10/2026 (docs/MODELS-RESEARCH.md), pas depuis le code."""

from __future__ import annotations

import unittest

from scoring import models


class PriceTests(unittest.TestCase):
    def test_default_model_is_haiku_5_5_and_it_is_priced(self) -> None:
        self.assertEqual(models.DEFAULT_MODEL, "claude-haiku-5-5")
        spec = models.spec_for(models.DEFAULT_MODEL)
        self.assertEqual((spec.line, spec.input, spec.output), ("haiku", 0.10, 0.50))
        self.assertEqual((spec.max_output_tokens, spec.cache_min_tokens), (128_000, 512))

    def test_a_lot_of_twenty_offers_on_haiku_5_5(self) -> None:
        # 3 900 tokens d'entrée à 0,10 $ + 2 340 de sortie à 0,50 $ par million.
        cost = models.cost_usd("claude-haiku-5-5", input_tokens=3_900, output_tokens=2_340)
        self.assertAlmostEqual(cost, 0.00039 + 0.00117, places=9)
        # Message Batches : moitié prix.
        half = models.cost_usd(
            "claude-haiku-5-5", input_tokens=3_900, output_tokens=2_340, batch=True
        )
        self.assertAlmostEqual(half, 0.00078, places=9)

    def test_cache_tokens_have_their_own_price(self) -> None:
        # Haiku 5.5 : écriture 0,125 $, lecture 0,01 $ par million (prompt sous 100 000 tokens).
        cost = models.cost_usd(
            "claude-haiku-5-5",
            input_tokens=10_000,
            output_tokens=0,
            cache_write_tokens=10_000,
            cache_read_tokens=10_000,
        )
        self.assertAlmostEqual(cost, 0.001 + 0.00125 + 0.0001, places=9)
        # Opus 5.5 lit le cache à 0,20 $ (pas 10 % de 4 $).
        cost = models.cost_usd(
            "claude-opus-5-5", input_tokens=0, output_tokens=0, cache_read_tokens=1_000_000
        )
        self.assertAlmostEqual(cost, 0.20, places=9)

    def test_a_prompt_over_100k_tokens_pays_five_times_on_the_whole_request(self) -> None:
        at_limit = models.cost_usd("claude-haiku-5-5", input_tokens=100_000, output_tokens=1_000)
        self.assertAlmostEqual(at_limit, 0.010 + 0.0005, places=9)
        over = models.cost_usd("claude-haiku-5-5", input_tokens=100_001, output_tokens=1_000)
        self.assertAlmostEqual(over, 100_001 * 0.50 / 1e6 + 0.0025, places=9)
        # Le seuil se compte sur tout le prompt, cache compris (lecture prudente de la grille).
        cached = models.cost_usd(
            "claude-haiku-5-5", input_tokens=1_000, output_tokens=0, cache_read_tokens=100_000
        )
        self.assertAlmostEqual(cached, 1_000 * 0.50 / 1e6 + 100_000 * 0.05 / 1e6, places=9)
        # Les autres modèles n'ont pas de palier.
        flat = models.cost_usd("claude-haiku-4-5", input_tokens=150_000, output_tokens=0)
        self.assertAlmostEqual(flat, 0.15, places=9)

    def test_previous_and_larger_models_keep_their_public_price(self) -> None:
        for model, price in {
            "claude-haiku-4-5": (1.0, 5.0),
            "claude-haiku-4-5-20251001": (1.0, 5.0),  # instantané daté du même modèle
            "claude-sonnet-5-5": (2.0, 10.0),
            "claude-opus-5-5": (4.0, 20.0),
            "claude-fable-5-1": (10.0, 50.0),
        }.items():
            spec = models.spec_for(model)
            self.assertEqual((spec.input, spec.output), price, model)

    def test_an_unknown_model_is_refused_never_priced_by_default(self) -> None:
        for model in ("claude-haiku-6", "claude-haiku-5-5-1", "claude-haiku-5", "gpt-x", ""):
            self.assertFalse(models.is_known(model), model)
            with self.assertRaises(models.UnknownModel) as ctx:
                models.cost_usd(model, input_tokens=1, output_tokens=1)
            self.assertIn("scoring/models.py", str(ctx.exception))


def listed(model_id: str, line: str | None, created: str) -> dict:
    return {"id": model_id, "line": line, "created_at": created}


class NewerModelTests(unittest.TestCase):
    CATALOGUE = [
        listed("claude-fable-5-1", "fable", "2026-09-01T00:00:00Z"),
        listed("claude-haiku-5-5", "haiku", "2026-10-07T00:00:00Z"),
        listed("claude-opus-5-5", "opus", "2026-09-20T00:00:00Z"),
        listed("claude-haiku-4-5-20251001", "haiku", "2025-10-01T00:00:00Z"),
    ]

    def test_nothing_newer_in_the_line_means_nothing_to_do(self) -> None:
        self.assertIsNone(models.newer_in_line("claude-haiku-5-5", self.CATALOGUE))

    def test_the_newest_model_of_the_same_line_is_proposed(self) -> None:
        newer = models.newer_in_line("claude-haiku-4-5", self.CATALOGUE)
        self.assertEqual(newer["id"], "claude-haiku-5-5")
        later = [
            *self.CATALOGUE,
            listed("claude-haiku-6", "haiku", "2027-02-01T00:00:00Z"),
            listed("claude-haiku-5-6", "haiku", "2026-12-01T00:00:00Z"),
            listed("claude-sonnet-6", "sonnet", "2027-03-01T00:00:00Z"),  # autre ligne
        ]
        self.assertEqual(models.newer_in_line("claude-haiku-5-5", later)["id"], "claude-haiku-6")

    def test_the_line_comes_from_the_api_never_from_the_name(self) -> None:
        odd = [
            *self.CATALOGUE,
            listed("claude-haiku-shaped-name", None, "2027-01-01T00:00:00Z"),
            listed("claude-swift-1", "haiku", "2027-01-02T00:00:00Z"),
        ]
        self.assertEqual(models.newer_in_line("claude-haiku-5-5", odd)["id"], "claude-swift-1")

    def test_a_configured_model_missing_from_the_api_is_an_error_not_a_silent_skip(self) -> None:
        with self.assertRaises(models.UnknownModel):
            models.newer_in_line("claude-haiku-5-5", self.CATALOGUE[:1])


if __name__ == "__main__":
    unittest.main()
