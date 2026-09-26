"""Backend sdk (chantier LLM, point 6) : sorties STRUCTURÉES (schéma JSON via
`output_config.format`) au lieu du parsing tolérant, et prompt caching sur le system
SEULEMENT s'il dépasse le minimum cacheable du modèle (doc Anthropic, 24/06/2026 :
Haiku 4.5 = 4 096 tokens, Sonnet 5 = 1 024, Opus 5 / Fable 5 = 512). Aucun appel réel :
faux client."""

from __future__ import annotations

import unittest
from types import SimpleNamespace

from scoring.backends import (
    CACHE_MIN_TOKENS,
    SDKBackend,
    cache_min_tokens,
    estimate_tokens,
)

SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array"}},
    "required": ["items"],
    "additionalProperties": False,
}


class FakeMessages:
    def __init__(self, text: str, stop_reason: str = "end_turn", **usage) -> None:
        self.text = text
        self.stop_reason = stop_reason
        self.usage = {"input_tokens": 100, "output_tokens": 20, **usage}
        self.calls: list[dict] = []

    def create(self, **params):
        self.calls.append(params)
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text=self.text)],
            stop_reason=self.stop_reason,
            usage=SimpleNamespace(**self.usage),
        )


def _backend(messages: FakeMessages, model: str = "claude-haiku-4-5") -> SDKBackend:
    return SDKBackend(model, client=SimpleNamespace(messages=messages))


class StructuredOutputTests(unittest.TestCase):
    def test_schema_becomes_output_config_and_the_answer_is_parsed(self) -> None:
        fake = FakeMessages('{"items":[{"i":1,"score":70}]}')
        comp = _backend(fake).complete("S", "U", 512, SCHEMA)
        params = fake.calls[0]
        self.assertEqual(
            params["output_config"], {"format": {"type": "json_schema", "schema": SCHEMA}}
        )
        self.assertEqual(params["system"], "S")
        self.assertEqual(params["messages"], [{"role": "user", "content": "U"}])
        self.assertEqual(comp.structured, {"items": [{"i": 1, "score": 70}]})

    def test_without_schema_no_output_config_and_no_structured(self) -> None:
        fake = FakeMessages("[1]")
        comp = _backend(fake).complete("S", "U", 512)
        self.assertNotIn("output_config", fake.calls[0])
        self.assertIsNone(comp.structured)
        self.assertEqual(comp.text, "[1]")

    def test_truncated_answer_is_an_error(self) -> None:
        fake = FakeMessages("{", stop_reason="max_tokens")
        with self.assertRaises(RuntimeError):
            _backend(fake).complete("S", "U", 512, SCHEMA)


class CachingTests(unittest.TestCase):
    def test_minimums_come_from_the_current_doc(self) -> None:
        self.assertEqual(cache_min_tokens("claude-haiku-4-5"), 4096)
        self.assertEqual(cache_min_tokens("claude-sonnet-5"), 1024)
        self.assertEqual(cache_min_tokens("claude-opus-5"), 512)
        self.assertEqual(cache_min_tokens("claude-fable-5-1"), 512)
        self.assertEqual(cache_min_tokens("claude-opus-4-6"), 4096)
        # Modèle inconnu : le minimum le plus exigeant — jamais un marqueur inutile.
        self.assertEqual(cache_min_tokens("claude-future-9"), max(CACHE_MIN_TOKENS.values()))

    def test_token_estimate_is_conservative(self) -> None:
        self.assertEqual(estimate_tokens(""), 0)
        self.assertLessEqual(estimate_tokens("a" * 4000), 1000)

    def test_short_system_is_not_marked_for_caching(self) -> None:
        fake = FakeMessages("[]")
        _backend(fake).complete("court", "U", 64)
        self.assertEqual(fake.calls[0]["system"], "court")

    def test_long_system_is_marked_on_a_model_where_it_can_be_cached(self) -> None:
        fake = FakeMessages("[]")
        long_system = "x" * (1024 * 4 + 400)  # ≈ 1 100 tokens : au-dessus du minimum Sonnet 5
        _backend(fake, "claude-sonnet-5").complete(long_system, "U", 64)
        self.assertEqual(
            fake.calls[0]["system"],
            [{"type": "text", "text": long_system, "cache_control": {"type": "ephemeral"}}],
        )

    def test_same_long_system_is_not_marked_on_haiku(self) -> None:
        fake = FakeMessages("[]")
        long_system = "x" * (1024 * 4 + 400)  # sous les 4 096 tokens de Haiku 4.5
        _backend(fake, "claude-haiku-4-5").complete(long_system, "U", 64)
        self.assertEqual(fake.calls[0]["system"], long_system)

    def test_cost_counts_cache_reads_and_writes(self) -> None:
        fake = FakeMessages(
            "[]", input_tokens=100, output_tokens=0,
            cache_read_input_tokens=1000, cache_creation_input_tokens=200,
        )
        comp = _backend(fake).complete("S", "U", 64)
        self.assertEqual((comp.cache_read_tokens, comp.cache_write_tokens), (1000, 200))
        self.assertEqual(comp.total_input_tokens, 1300)
        # Haiku : 1 $/M en entrée ; lecture 10 %, écriture 125 %.
        self.assertAlmostEqual(comp.cost_usd, (100 + 100 + 250) / 1e6)


if __name__ == "__main__":
    unittest.main()
