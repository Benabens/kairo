"""File `llm_job` côté Python (016 + 018) : enfilement idempotent (un seul job ouvert par
utilisateur et par type — waiting et running comptent), registre Message Batches porté par
la ligne du job, cumuls purs. Le cycle de vie (réclamation atomique, waiting / done / failed)
vit dans llm_worker.py — testé dans test_llm_worker_passes.py."""

from __future__ import annotations

import unittest
from datetime import UTC, datetime, timedelta

import llm_worker
from scoring.jobs import (
    JOB_KINDS,
    JobLedger,
    JobQueue,
    MemoryJobStore,
    accumulate_usage,
    advance_progress,
)

T0 = datetime(2026, 9, 27, 8, 30, tzinfo=UTC)
BEN, ALICE = "u-ben", "u-alice"


class Clock:
    def __init__(self, t: datetime = T0) -> None:
        self.t = t

    def __call__(self) -> datetime:
        return self.t

    def tick(self, seconds: float) -> None:
        self.t += timedelta(seconds=seconds)


def _queue() -> tuple[JobQueue, MemoryJobStore, Clock]:
    clock = Clock()
    store = MemoryJobStore()
    return JobQueue(store, now=clock), store, clock


class EnqueueTests(unittest.TestCase):
    def test_new_job_is_queued_with_the_given_backend(self) -> None:
        q, _s, clock = _queue()
        job, created = q.enqueue_or_existing(
            BEN, "rescore", {"reason": "profile_changed"}, backend="claude-cli"
        )
        self.assertTrue(created)
        self.assertEqual((job.status, job.backend, job.attempts), ("queued", "claude-cli", 0))
        self.assertEqual(job.payload["reason"], "profile_changed")
        self.assertEqual(job.created_at, clock.t)

    def test_one_open_job_per_user_and_kind(self) -> None:
        q, store, _c = _queue()
        first = q.enqueue(BEN, "rescore", {"reason": "a"}, backend="claude-cli")
        again, created = q.enqueue_or_existing(
            BEN, "rescore", {"reason": "b"}, backend="claude-cli"
        )
        other = q.enqueue(BEN, "requirements", backend="claude-cli")
        alice = q.enqueue(ALICE, "rescore", backend="sdk")
        self.assertFalse(created)
        self.assertEqual(first.id, again.id)  # idempotent : le job ouvert existant
        self.assertEqual(again.payload["reason"], "a")  # jamais écrasé
        self.assertEqual(len({first.id, other.id, alice.id}), 3)
        self.assertEqual(len(store.jobs), 3)

    def test_waiting_and_running_jobs_also_count_as_open(self) -> None:
        q, store, _c = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        for status in ("running", "waiting"):
            store.update(job.id, status=status)
            self.assertEqual(q.enqueue(BEN, "rescore", backend="claude-cli").id, job.id)

    def test_a_finished_job_allows_a_new_one(self) -> None:
        q, store, _c = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        store.update(job.id, status="done")
        self.assertNotEqual(q.enqueue(BEN, "rescore", backend="claude-cli").id, job.id)

    def test_unknown_kind_is_refused(self) -> None:
        q, _s, _c = _queue()
        with self.assertRaises(ValueError):
            q.enqueue(BEN, "invent", backend="claude-cli")  # type: ignore[arg-type]

    def test_kinds_are_aligned_with_the_worker_whitelist(self) -> None:
        # Même liste que llm_worker.KINDS (commandes), le RPC 018 et LlmJobKind (app).
        self.assertEqual(set(JOB_KINDS), set(llm_worker.KINDS))


class LedgerAndCumulTests(unittest.TestCase):
    def test_job_ledger_persists_the_batch_state_on_the_job(self) -> None:
        q, store, _c = _queue()
        job = q.enqueue(ALICE, "rescore", backend="sdk")
        ledger = JobLedger(q, job.id)
        self.assertIsNone(ledger.get())
        ledger.set({"batch_id": "msgbatch_1", "custom_ids": ["k1", "k2"]})
        self.assertEqual(store.jobs[job.id].batch["batch_id"], "msgbatch_1")
        self.assertEqual(ledger.get()["custom_ids"], ["k1", "k2"])
        ledger.set(None)
        self.assertIsNone(store.jobs[job.id].batch)

    def test_recent_jobs_for_a_user(self) -> None:
        q, _s, clock = _queue()
        a = q.enqueue(BEN, "rescore", backend="claude-cli")
        clock.tick(1)
        b = q.enqueue(BEN, "deadlines", backend="claude-cli")
        q.enqueue(ALICE, "rescore", backend="sdk")
        self.assertEqual([j.id for j in q.recent(BEN, limit=5)], [b.id, a.id])

    def test_accumulate_usage_and_advance_progress_are_pure_cumuls(self) -> None:
        u1 = {"backend": "claude-cli", "model": "claude-haiku-4-5", "billed": False, "calls": 15,
              "input_tokens": 30000, "output_tokens": 4000, "cost_usd": 0.05}
        u2 = {"calls": 5, "input_tokens": 10000, "output_tokens": 1000, "cost_usd": 0.01,
              "cache_read_tokens": 200}
        total = accumulate_usage(accumulate_usage(None, u1), u2)
        self.assertEqual(
            (total["calls"], total["input_tokens"], total["cache_read_tokens"]), (20, 40000, 200)
        )
        self.assertAlmostEqual(total["cost_usd"], 0.06)
        self.assertEqual(total["model"], "claude-haiku-4-5")
        self.assertEqual((total["backend"], total["billed"]), ("claude-cli", False))
        p = advance_progress(None, {"scored": 300, "planned": 1245, "remaining": 945})
        p = advance_progress(p, {"scored": 200, "remaining": 745})
        self.assertEqual(p, {"scored": 500, "planned": 1245, "remaining": 745, "passes": 2})


if __name__ == "__main__":
    unittest.main()
