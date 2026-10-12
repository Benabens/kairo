"""Backend sdk (chantier LLM, point 6) : sorties STRUCTURÉES (schéma JSON via
`output_config.format`) au lieu du parsing tolérant, et prompt caching sur le system
SEULEMENT s'il dépasse le minimum cacheable du modèle (doc Anthropic, 24/06/2026 :
Haiku 4.5 = 4 096 tokens, Sonnet 5 = 1 024, Opus 5 / Fable 5 = 512). Aucun appel réel :
faux client."""

from __future__ import annotations

import unittest
import unittest.mock
from types import SimpleNamespace

from scoring import llm
from scoring.backends import (
    CACHE_MIN_TOKENS,
    BilledFailure,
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


class BilledFailureTests(unittest.TestCase):
    """Une réponse reçue est facturée, exploitable ou non : ses compteurs doivent entrer
    dans l'usage du compte — sinon un compte qui provoque des réponses tronquées ou des
    refus ferait payer des appels que ni son plafond ni le plafond global ne verraient."""

    def test_truncated_refused_and_invalid_answers_carry_their_cost(self) -> None:
        cases = (
            FakeMessages("{", stop_reason="max_tokens", input_tokens=9000, output_tokens=3000),
            FakeMessages("", stop_reason="refusal", input_tokens=9000, output_tokens=5),
            FakeMessages("pas du JSON", input_tokens=9000, output_tokens=40),
        )
        for fake in cases:
            with self.assertRaises(BilledFailure) as ctx:
                _backend(fake).complete("S", "U", 512, SCHEMA)
            comp = ctx.exception.completion
            self.assertEqual(comp.input_tokens, 9000)
            self.assertGreater(comp.cost_usd, 0)

    def test_a_scoring_call_that_fails_after_being_billed_is_counted(self) -> None:
        fake = FakeMessages("{", stop_reason="max_tokens", input_tokens=9000, output_tokens=3000)
        client = llm.SDKClient("claude-haiku-4-5", client=SimpleNamespace(messages=fake))
        client.failure_mode = "none"
        client.retries = 1
        with unittest.mock.patch.object(llm.time, "sleep"):
            scored = client.score_batch({"keywords": []}, [{"id": "o1", "title": "T"}], [[]])
        self.assertEqual(scored, [None])  # rien d'inventé
        self.assertEqual(len(fake.calls), 2)  # l'essai et sa reprise
        self.assertEqual(client.stats.calls, 2)  # … tous deux comptés
        self.assertEqual(client.stats.input_tokens, 18000)
        self.assertGreater(client.stats.cost_usd, 0)

    def test_an_answer_that_parses_but_cannot_be_read_is_counted_once(self) -> None:
        fake = FakeMessages('{"items": "pas une liste"}', input_tokens=500, output_tokens=10)
        client = llm.SDKClient("claude-haiku-4-5", client=SimpleNamespace(messages=fake))
        client.failure_mode = "none"
        client.retries = 0
        client.score_batch({"keywords": []}, [{"id": "o1", "title": "T"}], [[]])
        self.assertEqual(client.stats.calls, 1)
        self.assertEqual(client.stats.input_tokens, 500)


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
            "[]",
            input_tokens=100,
            output_tokens=0,
            cache_read_input_tokens=1000,
            cache_creation_input_tokens=200,
        )
        comp = _backend(fake).complete("S", "U", 64)
        self.assertEqual((comp.cache_read_tokens, comp.cache_write_tokens), (1000, 200))
        self.assertEqual(comp.total_input_tokens, 1300)
        # Haiku : 1 $/M en entrée ; lecture 10 %, écriture 125 %.
        self.assertAlmostEqual(comp.cost_usd, (100 + 100 + 250) / 1e6)


if __name__ == "__main__":
    unittest.main()


class ModelTableTests(unittest.TestCase):
    """Le backend facturé ne connaît que les modèles de `scoring/models.py`."""

    def test_a_model_without_a_known_price_is_refused_before_any_call(self) -> None:
        from scoring.models import UnknownModel

        fake = FakeMessages("{}")
        with self.assertRaises(UnknownModel):
            _backend(fake, "claude-haiku-6")
        self.assertEqual(fake.calls, [])

    def test_the_billed_client_falls_back_to_waiting_with_the_reason_logged(self) -> None:
        from scoring import llm

        client, notes = llm.resolve_client("sdk", "claude-haiku-6", "none")
        self.assertIsInstance(
            client, llm.MockClient
        )  # routing → BackendUnavailable : le job attend
        self.assertTrue(any("claude-haiku-6" in n and "sans prix connu" in n for n in notes))

    def test_haiku_5_5_cost_follows_its_own_grid(self) -> None:
        fake = FakeMessages("ok", input_tokens=3_900, output_tokens=2_340)
        backend = _backend(fake, "claude-haiku-5-5")
        self.assertAlmostEqual(backend.complete("S", "U", 512).cost_usd, 0.00156, places=9)
        resp = fake.create()
        half = backend.completion_from_message(resp, discount=0.5)
        self.assertAlmostEqual(half.cost_usd, 0.00078, places=9)

    def test_thinking_is_switched_off_where_the_model_thinks_by_default(self) -> None:
        fake = FakeMessages("ok")
        _backend(fake, "claude-haiku-5-5").complete("S", "U", 512)
        self.assertEqual(fake.calls[0]["thinking"], {"type": "disabled"})
        old = FakeMessages("ok")
        _backend(old, "claude-haiku-4-5").complete("S", "U", 512)
        self.assertNotIn("thinking", old.calls[0])
        for sampling in ("temperature", "top_p", "top_k"):  # refusés par les modèles 5.5
            self.assertNotIn(sampling, fake.calls[0])

    def test_max_tokens_never_exceeds_what_the_model_can_write(self) -> None:
        fake = FakeMessages("ok")
        _backend(fake, "claude-haiku-4-5").complete("S", "U", 500_000)
        self.assertEqual(fake.calls[0]["max_tokens"], 64_000)

    def test_output_room_grows_with_the_tokenizer_of_the_model(self) -> None:
        # Un lot de 20 offres demande 2 312 tokens de sortie, calibrés sur Haiku 4.5. Le même
        # texte fait ~30 % de tokens en plus sur Haiku 5.5 : sans marge, la réponse serait tronquée.
        new, old = FakeMessages("ok"), FakeMessages("ok")
        _backend(new, "claude-haiku-5-5").complete("S", "U", 2312)
        _backend(old, "claude-haiku-4-5").complete("S", "U", 2312)
        self.assertEqual(old.calls[0]["max_tokens"], 2312)
        self.assertEqual(new.calls[0]["max_tokens"], 3006)

    def test_a_refusal_is_an_error_never_a_score(self) -> None:
        fake = FakeMessages("", stop_reason="refusal")
        with self.assertRaises(RuntimeError) as ctx:
            _backend(fake, "claude-haiku-5-5").complete("S", "U", 512, SCHEMA)
        self.assertIn("refus", str(ctx.exception))

    def test_default_model_is_the_one_of_the_table(self) -> None:
        import os
        from unittest import mock

        from scoring import llm, models

        with mock.patch.dict(os.environ, {"KAIRO_LLM_MODEL": "", "VIGIE_LLM_MODEL": ""}):
            self.assertEqual(llm.default_model(), models.DEFAULT_MODEL)
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MODEL": "claude-sonnet-5-5"}):
            self.assertEqual(llm.default_model(), "claude-sonnet-5-5")
