"""File `llm_job` (point 7, schéma 016 + 018) : idempotence (un seul job ouvert par
utilisateur et par type), réclamation atomique par backend, répit après échec (le job
ATTEND, jamais de bascule), cumul d'usage et progression, registre Message Batches.
Testé à travers `JobQueue` sur un magasin en mémoire ; le magasin Supabase est un
adaptateur mince (tests SQL de la 018 dans test_llm_jobs_db.py)."""

from __future__ import annotations

import unittest
from datetime import UTC, datetime, timedelta

from scoring.jobs import JobLedger, JobQueue, MemoryJobStore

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
        job = q.enqueue(BEN, "rescore", {"reason": "profile_changed"}, backend="claude-cli")
        self.assertEqual((job.status, job.backend, job.attempts), ("queued", "claude-cli", 0))
        self.assertEqual(job.payload["reason"], "profile_changed")
        self.assertEqual(job.created_at, clock.t)

    def test_one_open_job_per_user_and_kind(self) -> None:
        q, store, _c = _queue()
        first = q.enqueue(BEN, "rescore", {"reason": "a"}, backend="claude-cli")
        again = q.enqueue(BEN, "rescore", {"reason": "b"}, backend="claude-cli")
        other = q.enqueue(BEN, "requirements", backend="claude-cli")
        alice = q.enqueue(ALICE, "rescore", backend="sdk")
        self.assertEqual(first.id, again.id)  # idempotent : le job ouvert existant
        self.assertEqual(again.payload["reason"], "a")  # jamais écrasé
        self.assertEqual(len({first.id, other.id, alice.id}), 3)
        self.assertEqual(len(store.jobs), 3)

    def test_waiting_and_running_jobs_also_count_as_open(self) -> None:
        q, _s, _c = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        q.claim("claude-cli", worker="mac:1")
        self.assertEqual(q.enqueue(BEN, "rescore", backend="claude-cli").id, job.id)
        q.retry_later(job.id, "limite d'usage", delay_s=60)
        self.assertEqual(q.enqueue(BEN, "rescore", backend="claude-cli").id, job.id)

    def test_a_finished_job_allows_a_new_one(self) -> None:
        q, _s, _c = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        q.claim("claude-cli", worker="mac:1")
        q.finish(job.id)
        self.assertNotEqual(q.enqueue(BEN, "rescore", backend="claude-cli").id, job.id)

    def test_unknown_kind_is_refused(self) -> None:
        q, _s, _c = _queue()
        with self.assertRaises(ValueError):
            q.enqueue(BEN, "invent", backend="claude-cli")


class ClaimTests(unittest.TestCase):
    def test_claim_only_its_backend_oldest_first(self) -> None:
        q, _s, clock = _queue()
        q.enqueue(ALICE, "rescore", backend="sdk")
        clock.tick(1)
        ben = q.enqueue(BEN, "rescore", backend="claude-cli")
        clock.tick(1)
        ben2 = q.enqueue(BEN, "requirements", backend="claude-cli")
        self.assertEqual(q.claim("claude-cli", worker="mac:1").id, ben.id)
        self.assertEqual(q.claim("claude-cli", worker="mac:1").id, ben2.id)
        self.assertIsNone(q.claim("claude-cli", worker="mac:1"))

    def test_claim_marks_running_and_counts_attempts(self) -> None:
        q, store, clock = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        got = q.claim("claude-cli", worker="mac:42")
        self.assertEqual((got.status, got.attempts, got.worker), ("running", 1, "mac:42"))
        self.assertEqual(got.started_at, clock.t)
        self.assertEqual(store.jobs[job.id].status, "running")

    def test_claim_respects_run_after_and_keeps_the_backend(self) -> None:
        q, _s, clock = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        q.claim("claude-cli", worker="w")
        waiting = q.retry_later(job.id, "limite d'usage", delay_s=1800)
        self.assertEqual(waiting.status, "waiting")
        self.assertIsNone(q.claim("claude-cli", worker="w"))  # trop tôt : le job attend
        self.assertIsNone(q.claim("sdk", worker="ci"))  # jamais basculé vers sdk
        clock.tick(1801)
        again = q.claim("claude-cli", worker="w")
        self.assertEqual((again.id, again.attempts, again.backend), (job.id, 2, "claude-cli"))

    def test_claim_can_filter_kinds(self) -> None:
        q, _s, _c = _queue()
        q.enqueue(BEN, "rescore", backend="claude-cli")
        req = q.enqueue(BEN, "requirements", backend="claude-cli")
        self.assertEqual(q.claim("claude-cli", worker="w", kinds=("requirements",)).id, req.id)


class LifecycleTests(unittest.TestCase):
    def test_finish_done_and_failed(self) -> None:
        q, store, clock = _queue()
        a = q.enqueue(BEN, "rescore", backend="claude-cli")
        q.claim("claude-cli", worker="w")
        q.finish(a.id)
        self.assertEqual((store.jobs[a.id].status, store.jobs[a.id].finished_at), ("done", clock.t))
        b = q.enqueue(BEN, "requirements", backend="claude-cli")
        q.claim("claude-cli", worker="w")
        q.finish(b.id, error="8 échecs d'affilée")
        self.assertEqual(store.jobs[b.id].status, "failed")
        self.assertEqual(store.jobs[b.id].last_error, "8 échecs d'affilée")

    def test_progress_and_usage_accumulate(self) -> None:
        q, store, _c = _queue()
        job = q.enqueue(BEN, "rescore", backend="claude-cli")
        q.claim("claude-cli", worker="w")
        q.progress(job.id, {"planned": 1245, "scored": 300, "remaining": 945})
        q.record_usage(job.id, {
            "backend": "claude-cli", "model": "claude-haiku-4-5", "billed": False,
            "calls": 15, "input_tokens": 30000, "output_tokens": 4000, "cost_usd": 0.05,
        })
        q.record_usage(job.id, {"calls": 5, "input_tokens": 10000, "output_tokens": 1000,
                                "cost_usd": 0.01, "cache_read_tokens": 200})
        row = store.jobs[job.id]
        self.assertEqual(row.progress["scored"], 300)
        self.assertEqual(row.usage["calls"], 20)
        self.assertEqual(row.usage["input_tokens"], 40000)
        self.assertEqual(row.usage["cache_read_tokens"], 200)
        self.assertAlmostEqual(row.usage["cost_usd"], 0.06)
        self.assertEqual(row.usage["model"], "claude-haiku-4-5")
        self.assertEqual(row.usage["backend"], "claude-cli")
        self.assertFalse(row.usage["billed"])

    def test_job_ledger_persists_the_batch_state_on_the_job(self) -> None:
        q, store, _c = _queue()
        job = q.enqueue(ALICE, "rescore", backend="sdk")
        ledger = JobLedger(q, job.id)
        self.assertIsNone(ledger.get())
        ledger.set({"batch_id": "msgbatch_1", "custom_ids": ["0", "1"]})
        self.assertEqual(store.jobs[job.id].batch["batch_id"], "msgbatch_1")
        self.assertEqual(ledger.get()["custom_ids"], ["0", "1"])
        ledger.set(None)
        self.assertIsNone(store.jobs[job.id].batch)

    def test_recent_jobs_for_a_user(self) -> None:
        q, _s, clock = _queue()
        a = q.enqueue(BEN, "rescore", backend="claude-cli")
        clock.tick(1)
        b = q.enqueue(BEN, "deadlines", backend="claude-cli")
        q.enqueue(ALICE, "rescore", backend="sdk")
        self.assertEqual([j.id for j in q.recent(BEN, limit=5)], [b.id, a.id])


if __name__ == "__main__":
    unittest.main()
