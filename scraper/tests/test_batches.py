"""Backend sdk, jobs de masse (chantier LLM, point 5) : API Message Batches — création,
polling, récupération, REPRISE si le process meurt (l'id du lot est persisté dans un
registre = la ligne `llm_job`). 50 % moins cher. Tout en mock : aucun appel réel."""

from __future__ import annotations

import json
import unittest
from types import SimpleNamespace

from scoring.backends import SDKBackend
from scoring.batches import (
    BatchError,
    BatchItem,
    MemoryLedger,
    MessageBatchRunner,
)


class FakeBatches:
    """`client.messages.batches` simulé : `ended_after` polls avant la fin."""

    def __init__(self, ended_after: int = 2, results: list | None = None) -> None:
        self.created: list[dict] = []
        self.cancelled: list[str] = []
        self.retrieves = 0
        self.ended_after = ended_after
        self._results = results or []

    def create(self, requests):
        self.created.append({"requests": list(requests)})
        return SimpleNamespace(id=f"msgbatch_{len(self.created)}", processing_status="in_progress")

    def cancel(self, batch_id):
        self.cancelled.append(batch_id)

    def retrieve(self, batch_id):
        self.retrieves += 1
        status = "ended" if self.retrieves >= self.ended_after else "in_progress"
        return SimpleNamespace(
            id=batch_id, processing_status=status,
            request_counts=SimpleNamespace(processing=0, succeeded=0, errored=0),
        )

    def results(self, batch_id):
        # Une liste de listes = résultats PAR lot créé (ordre de création) ; sinon
        # la même liste pour tous.
        if self._results and isinstance(self._results[0], list):
            index = int(str(batch_id).rsplit("_", 1)[1]) - 1
            return iter(self._results[index] if index < len(self._results) else [])
        return iter(self._results)


def _ok(custom_id: str, text: str, itok: int = 100, otok: int = 10):
    return SimpleNamespace(
        custom_id=custom_id,
        result=SimpleNamespace(
            type="succeeded",
            message=SimpleNamespace(
                content=[SimpleNamespace(type="text", text=text)],
                stop_reason="end_turn",
                usage=SimpleNamespace(input_tokens=itok, output_tokens=otok),
            ),
        ),
    )


def _err(custom_id: str, kind: str = "errored", etype: str = "api_error"):
    return SimpleNamespace(
        custom_id=custom_id,
        result=SimpleNamespace(type=kind, error=SimpleNamespace(type=etype)),
    )


def _backend(batches: FakeBatches) -> SDKBackend:
    client = SimpleNamespace(messages=SimpleNamespace(batches=batches))
    return SDKBackend("claude-haiku-4-5", client=client)


def _runner(
    batches: FakeBatches, ledger=None, **kw
) -> tuple[MessageBatchRunner, list[float]]:
    sleeps: list[float] = []
    runner = MessageBatchRunner(
        _backend(batches), ledger or MemoryLedger(), poll_s=5, sleep=sleeps.append, **kw
    )
    return runner, sleeps


def _items(n: int) -> list[BatchItem]:
    return [BatchItem(f"it-{i}", "S", f"U{i}", 256, None) for i in range(n)]


class LifecycleTests(unittest.TestCase):
    def test_create_poll_collect_keyed_by_custom_id(self) -> None:
        batches = FakeBatches(ended_after=3, results=[_ok("it-1", "B"), _ok("it-0", "A")])
        ledger = MemoryLedger()
        runner, sleeps = _runner(batches, ledger)
        out = runner.run(_items(2))
        self.assertEqual(len(batches.created), 1)
        reqs = batches.created[0]["requests"]
        self.assertEqual([r["custom_id"] for r in reqs], ["it-0", "it-1"])
        self.assertEqual(reqs[0]["params"]["messages"], [{"role": "user", "content": "U0"}])
        self.assertEqual(len(sleeps), 2)  # deux polls « en cours » avant « ended »
        self.assertEqual(out["it-0"].text, "A")
        self.assertEqual(out["it-1"].text, "B")
        self.assertIsNone(ledger.get())  # registre vidé une fois les résultats en main

    def test_batch_id_is_persisted_before_polling(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("it-0", "A")])
        ledger = MemoryLedger()
        runner, _ = _runner(batches, ledger)
        seen: list[dict | None] = []
        original = ledger.set

        def spy(state):
            seen.append(state)
            original(state)

        ledger.set = spy  # type: ignore[method-assign]
        runner.run(_items(1))
        self.assertEqual(seen[0]["batch_id"], "msgbatch_1")
        self.assertEqual(seen[0]["custom_ids"], ["it-0"])

    def test_resume_reuses_the_persisted_batch_without_creating(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("it-0", "A"), _ok("it-1", "B")])
        ledger = MemoryLedger({"batch_id": "msgbatch_old", "custom_ids": ["it-0", "it-1"]})
        runner, _ = _runner(batches, ledger)
        out = runner.run(_items(2))
        self.assertEqual(batches.created, [])  # reprise : rien de recréé
        self.assertEqual(sorted(out), ["it-0", "it-1"])

    def test_stale_ledger_for_other_items_is_replaced(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("it-0", "A")])
        ledger = MemoryLedger({"batch_id": "msgbatch_old", "custom_ids": ["zz"]})
        runner, _ = _runner(batches, ledger)
        runner.run(_items(1))
        self.assertEqual(len(batches.created), 1)
        # Le lot abandonné ne sera jamais relu : il est annulé (ce qu'il reste à traiter
        # n'est plus facturé) au lieu de tourner dans le vide.
        self.assertEqual(batches.cancelled, ["msgbatch_old"])

    def test_an_unusable_batch_answer_still_carries_what_it_cost(self) -> None:
        truncated = SimpleNamespace(
            custom_id="it-0",
            result=SimpleNamespace(
                type="succeeded",
                message=SimpleNamespace(
                    content=[SimpleNamespace(type="text", text="{")],
                    stop_reason="max_tokens",
                    usage=SimpleNamespace(input_tokens=8000, output_tokens=2000),
                ),
            ),
        )
        batches = FakeBatches(ended_after=1, results=[truncated])
        runner, _ = _runner(batches)
        out = runner.run(_items(1))
        self.assertEqual(out["it-0"].kind, "invalid")
        self.assertEqual(out["it-0"].completion.input_tokens, 8000)
        self.assertGreater(out["it-0"].completion.cost_usd, 0)

    def test_errored_expired_and_missing_items(self) -> None:
        batches = FakeBatches(
            ended_after=1,
            results=[_ok("it-0", "A"), _err("it-1"), _err("it-2", "expired", "expired")],
        )
        runner, _ = _runner(batches)
        out = runner.run(_items(4))
        self.assertEqual(out["it-0"].text, "A")
        self.assertIsInstance(out["it-1"], BatchError)
        self.assertIsInstance(out["it-2"], BatchError)
        self.assertIsInstance(out["it-3"], BatchError)  # absent des résultats
        self.assertEqual(out["it-3"].kind, "missing")

    def test_batch_pricing_is_half(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("it-0", "A", itok=1_000_000, otok=0)])
        runner, _ = _runner(batches)
        out = runner.run(_items(1))
        self.assertAlmostEqual(out["it-0"].cost_usd, 0.5)  # Haiku 1 $/M → 0,50 $ en lot

    def test_gives_up_after_max_wait_but_keeps_the_ledger(self) -> None:
        batches = FakeBatches(ended_after=10_000)
        ledger = MemoryLedger()
        runner, sleeps = _runner(batches, ledger, max_wait_s=12)
        with self.assertRaises(TimeoutError):
            runner.run(_items(1))
        self.assertEqual(ledger.get()["batch_id"], "msgbatch_1")  # un prochain process reprend
        self.assertEqual(len(sleeps), 3)  # 0, 5, 10 → 15 > 12

    def test_schema_and_system_go_through_request_params(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("it-0", '{"items":[]}')])
        runner, _ = _runner(batches)
        schema = {"type": "object", "properties": {}, "additionalProperties": False}
        out = runner.run([BatchItem("it-0", "SYS", "U", 128, schema)])
        params = batches.created[0]["requests"][0]["params"]
        self.assertEqual(params["system"], "SYS")
        self.assertEqual(params["output_config"]["format"]["schema"], schema)
        self.assertEqual(out["it-0"].structured, {"items": []})


def _batch_client(batches: FakeBatches):
    """Client sdk en mode lot (Message Batches), sans attente réelle."""
    from scoring import llm

    backend = _backend(batches)
    client = llm.LLMClient("claude-haiku-4-5", failure_mode="none", backend=backend)
    client.batch_runner = MessageBatchRunner(
        backend, MemoryLedger(), poll_s=1, sleep=lambda _s: None
    )
    return client


def _score_answer(score: int, i: int = 1) -> str:
    return json.dumps({"items": [{"i": i, "score": score, "reason": "r", "kind": "internship"}]})


class ClientIntegrationTests(unittest.TestCase):
    """`LLMClient.complete_many` : appels directs par défaut, Message Batches quand un
    runner est branché (jobs de masse sdk) ; les compteurs suivent."""

    def test_direct_mode_calls_the_backend_once_per_request(self) -> None:
        from scoring import llm
        from scoring.backends import Completion

        calls: list[str] = []

        class Probe:
            name, real, billed, mode = "probe", False, False, "sonde"

            def complete(self, system, user, max_out, schema=None):
                calls.append(user)
                if user == "boom":
                    raise RuntimeError("x")
                return Completion(text=user.upper(), input_tokens=1, output_tokens=1)

        client = llm.LLMClient("m", failure_mode="none", backend=Probe())
        reqs = [("S", "a", 10, None), ("S", "boom", 10, None), ("S", "b", 10, None)]
        out = client.complete_many(reqs)
        self.assertEqual([c.text if c else None for c in out], ["A", None, "B"])
        self.assertEqual(client.stats.calls, 2)
        self.assertEqual(client.stats.errors, ["RuntimeError: x"])

    def test_batch_mode_uses_the_runner_and_keeps_order(self) -> None:
        batches = FakeBatches(ended_after=1, results=[_ok("1", "B"), _err("2"), _ok("0", "A")])
        client = _batch_client(batches)
        reqs = [("S", "u0", 10, None), ("S", "u1", 10, None), ("S", "u2", 10, None)]
        out = client.complete_many(reqs)
        self.assertEqual([c.text if c else None for c in out], ["A", "B", None])
        self.assertEqual(client.stats.calls, 2)
        self.assertTrue(any("api_error" in e for e in client.stats.errors))

    def test_score_batches_in_batch_mode(self) -> None:
        answer = _score_answer(88)
        batches = FakeBatches(ended_after=1, results=[_ok("0", answer), _err("1")])
        client = _batch_client(batches)
        offers = [[{"title": "A", "kind": "internship"}], [{"title": "B", "kind": "job"}]]
        out = client.score_batches({}, offers, [[[]], [[]]])
        self.assertEqual(out[0][0].score, 88)  # type: ignore[union-attr]
        self.assertEqual(out[1], [None])  # lot en échec : rien d'inventé (failure_mode none)


class ContentKeyTests(unittest.TestCase):
    """La reprise d'un lot est sûre parce que le `custom_id` vient du CONTENU (ids des
    lignes), jamais de la position : une sélection différente = un nouveau lot."""

    def test_keys_are_stable_short_and_content_bound(self) -> None:
        from scoring.llm import content_key

        k1 = content_key(["a", "b"])
        self.assertEqual(k1, content_key(["a", "b"]))
        self.assertNotEqual(k1, content_key(["b", "a"]))
        self.assertLessEqual(len(k1), 64)

    def test_resume_only_when_the_same_rows_are_selected(self) -> None:
        from scoring.llm import content_key

        # Registre d'un lot interrompu, clés = contenu de la sélection précédente.
        old_keys = [content_key(["u0", "u1"]), content_key(["u2", "u3"])]
        ledger = MemoryLedger({"batch_id": "msgbatch_old", "custom_ids": old_keys})
        batches = FakeBatches(ended_after=1, results=[
            _ok(old_keys[0], _score_answer(70)), _ok(old_keys[1], _score_answer(60)),
        ])
        client = _batch_client(batches)
        client.batch_runner.ledger = ledger
        same = [[{"id": "u0"}, {"id": "u1"}], [{"id": "u2"}, {"id": "u3"}]]
        out = client.score_batches({}, same, [[[], []], [[], []]])
        self.assertEqual(batches.created, [])  # même sélection : REPRISE, rien recréé
        self.assertEqual(out[0][0].score, 70)  # type: ignore[union-attr]
        # Sélection différente (une offre fraîche en tête) : le vieux lot ne peut pas
        # être appliqué à d'autres offres → nouveau lot.
        ledger2 = MemoryLedger({"batch_id": "msgbatch_old", "custom_ids": old_keys})
        batches2 = FakeBatches(ended_after=1, results=[])
        client2 = _batch_client(batches2)
        client2.batch_runner.ledger = ledger2
        shifted = [[{"id": "u9"}, {"id": "u0"}], [{"id": "u1"}, {"id": "u2"}]]
        client2.score_batches({}, shifted, [[[], []], [[], []]])
        self.assertEqual(len(batches2.created), 1)


class ScriptsInBatchModeTests(unittest.TestCase):
    """Les trois jobs de masse passent par UN lot Message Batches quand le client est en
    mode lot ; les écritures et les garde-fous (rien d'inventé) sont inchangés."""

    def test_rescore_writes_every_row_from_one_message_batch(self) -> None:
        import rescore
        from scoring.llm import content_key

        rows = [{"id": f"u{i}", "title": f"Role {i}", "kind": "internship"} for i in range(5)]
        keys = [content_key(["u0", "u1"]), content_key(["u2", "u3"]), content_key(["u4"])]
        answers = [
            _ok(keys[0], json.dumps({"items": [
                {"i": k, "score": 80 + k, "reason": "r", "kind": "internship"} for k in (1, 2)
            ]})),
            _ok(keys[1], json.dumps({"items": [
                {"i": k, "score": 60 + k, "reason": "r", "kind": "internship"} for k in (1, 2)
            ]})),
            _err(keys[2]),
        ]
        batches = FakeBatches(ended_after=1, results=answers)
        client = _batch_client(batches)
        written: list[tuple[str, int]] = []
        report = rescore.score_rows(
            rows, {}, client, lambda row, sc: written.append((row["id"], sc.score)),
            batch_size=2, workers=3, log=lambda _m: None,
        )
        self.assertEqual(len(batches.created), 1)  # un seul lot pour les 3 lots de 2
        self.assertEqual(len(batches.created[0]["requests"]), 3)
        self.assertEqual(sorted(written), [("u0", 81), ("u1", 82), ("u2", 61), ("u3", 62)])
        self.assertEqual(report.failed_batches, 1)  # le 3e lot : erreur API, rien d'inventé

    def test_deadlines_reads_one_message_batch_and_validates_as_usual(self) -> None:
        import deadlines_llm

        text = "Please complete your application before October 9, 2026. Thanks."
        rows = [
            {"id": f"r{i}", "title": "Intern", "company": "Acme", "kind": "internship",
             "source": "indeed", "posted_at": "2026-09-10", "score": 80, "description": text}
            for i in range(3)
        ]
        found = json.dumps({"items": [{"i": 1, "deadline": "2026-10-09",
                                        "quote": "application before October 9, 2026",
                                        "confidence": "high"}]})
        from scoring.llm import content_key

        keys = [content_key([f"r{i}"]) for i in range(3)]
        batches = FakeBatches(
            ended_after=1, results=[_ok(keys[0], found), _ok(keys[1], found), _err(keys[2])]
        )
        client = _batch_client(batches)
        written: dict[str, str] = {}
        report = deadlines_llm.check_rows(
            rows, client, lambda row, v: written.__setitem__(row["id"], v.status),
            today=__import__("datetime").date(2026, 9, 17), batch_size=1, workers=2,
            log=lambda _m: None,
        )
        self.assertEqual(len(batches.created), 1)
        self.assertEqual(written, {"r0": "found", "r1": "found"})  # r2 : lot en échec, non marquée
        self.assertEqual(report.failed_batches, 1)

    def test_requirements_uses_one_message_batch_then_one_for_retries(self) -> None:
        import fit
        import requirements

        me = fit.load_me()
        rows = [
            {"id": f"id-{i}", "title": "Intern", "company": "Acme", "kind": "internship",
             "deadline": "2026-10-01", "description": "Master's students only. 6 months."}
            for i in range(3)
        ]
        lot = json.dumps(
            {"items": [{"id": "id-0", "documents": []}, {"id": "id-1", "documents": []}]}
        )
        alone = json.dumps({"items": [{"id": "id-2", "documents": []}]})
        from scoring.llm import content_key

        k_lot, k_alone = content_key(["id-0", "id-1", "id-2"]), content_key(["id-2"])
        batches = FakeBatches(ended_after=1, results=[[_ok(k_lot, lot)], [_ok(k_alone, alone)]])
        client = _batch_client(batches)
        written: list[str] = []
        report = requirements.check_rows(
            rows, client, lambda row, *_a: written.append(row["id"]),
            me=me, today=__import__("datetime").date(2026, 9, 17), batch_size=5,
            log=lambda _m: None,
        )
        # 1er lot Message Batches : le lot de 3 (id-2 manquant) ; 2e : la relance seule.
        self.assertEqual(len(batches.created), 2)
        self.assertEqual(sorted(written), ["id-0", "id-1", "id-2"])
        self.assertEqual(report.retried_alone, 1)


if __name__ == "__main__":
    unittest.main()
