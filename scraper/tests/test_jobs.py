"""File `llm_job` (chantier LLM, point 7) : idempotence (un seul job ouvert par
utilisateur et par type), réclamation atomique par backend, répit après échec (le job
ATTEND, jamais de bascule de backend), registre Message Batches, progression, usage.
Testé à travers l'interface `JobQueue` sur un magasin en mémoire ; le magasin Supabase
est un adaptateur mince (tests SQL de la migration 016 dans test_llm_jobs_db.py)."""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime, timedelta
from unittest import mock

from scoring import llm
from scoring.jobs import (
    JobLedger,
    JobQueue,
    MemoryJobStore,
    QuotaExceeded,
    check_quota,
)

OWNER = {"KAIRO_OWNER_EMAIL": "ben@example.com"}
T0 = datetime(2026, 9, 26, 8, 30, tzinfo=UTC)


class Clock:
    def __init__(self, t: datetime = T0) -> None:
        self.t = t

    def __call__(self) -> datetime:
        return self.t

    def tick(self, seconds: float) -> None:
        self.t += timedelta(seconds=seconds)


def _queue(clock: Clock | None = None) -> tuple[JobQueue, MemoryJobStore, Clock]:
    clock = clock or Clock()
    store = MemoryJobStore()
    return JobQueue(store, now=clock), store, clock


class EnqueueTests(unittest.TestCase):
    def test_backend_is_routed_by_user(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            ben = q.enqueue("ben@example.com", "rescore", {"reason": "profile_changed"})
            alice = q.enqueue("alice@example.com", "rescore")
        self.assertEqual(ben.backend, "claude-cli")
        self.assertEqual(alice.backend, "sdk")
        self.assertEqual(ben.status, "queued")
        self.assertEqual(ben.payload["reason"], "profile_changed")

    def test_one_open_job_per_user_and_kind(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, store, _c = _queue()
            first = q.enqueue("ben@example.com", "rescore", {"reason": "a"})
            again = q.enqueue("ben@example.com", "rescore", {"reason": "b"})
            other = q.enqueue("ben@example.com", "requirements")
        self.assertEqual(first.id, again.id)  # idempotent : le job ouvert existant
        self.assertEqual(again.payload["reason"], "a")  # jamais écrasé
        self.assertNotEqual(first.id, other.id)
        self.assertEqual(len(store.jobs), 2)

    def test_a_running_job_also_counts_as_open(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            job = q.enqueue("ben@example.com", "rescore")
            claimed = q.claim("claude-cli", worker="mac:1")
            self.assertEqual(claimed.id, job.id)
            self.assertEqual(q.enqueue("ben@example.com", "rescore").id, job.id)

    def test_a_finished_job_allows_a_new_one(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            job = q.enqueue("ben@example.com", "rescore")
            q.claim("claude-cli", worker="mac:1")
            q.finish(job.id)
            self.assertNotEqual(q.enqueue("ben@example.com", "rescore").id, job.id)

    def test_unknown_kind_is_refused(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            with self.assertRaises(ValueError):
                q.enqueue("ben@example.com", "invent")


class ClaimTests(unittest.TestCase):
    def test_claim_only_its_backend_oldest_first(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, clock = _queue()
            q.enqueue("alice@example.com", "rescore")  # sdk
            clock.tick(1)
            ben = q.enqueue("ben@example.com", "rescore")  # claude-cli
            clock.tick(1)
            ben2 = q.enqueue("ben@example.com", "requirements")
            self.assertEqual(q.claim("claude-cli", worker="mac:1").id, ben.id)
            self.assertEqual(q.claim("claude-cli", worker="mac:1").id, ben2.id)
            self.assertIsNone(q.claim("claude-cli", worker="mac:1"))  # plus rien pour ce backend

    def test_claim_marks_running_and_counts_attempts(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, store, clock = _queue()
            job = q.enqueue("ben@example.com", "rescore")
            got = q.claim("claude-cli", worker="mac:42")
        self.assertEqual(got.status, "running")
        self.assertEqual(got.attempts, 1)
        self.assertEqual(got.worker, "mac:42")
        self.assertEqual(got.started_at, clock.t)
        self.assertEqual(store.jobs[job.id].status, "running")

    def test_claim_respects_run_after(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, clock = _queue()
            job = q.enqueue("ben@example.com", "rescore")
            q.claim("claude-cli", worker="w")
            q.retry_later(job.id, "limite d'usage", delay_s=1800)
            self.assertIsNone(q.claim("claude-cli", worker="w"))  # trop tôt : le job attend
            clock.tick(1801)
            again = q.claim("claude-cli", worker="w")
            self.assertEqual(again.id, job.id)
            self.assertEqual(again.attempts, 2)
            self.assertEqual(again.backend, "claude-cli")  # jamais basculé vers sdk

    def test_claim_can_filter_kinds(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            q.enqueue("ben@example.com", "rescore")
            req = q.enqueue("ben@example.com", "requirements")
            self.assertEqual(q.claim("claude-cli", worker="w", kinds=("requirements",)).id, req.id)


class LifecycleTests(unittest.TestCase):
    def test_finish_done_and_failed(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, store, clock = _queue()
            a = q.enqueue("ben@example.com", "rescore")
            q.claim("claude-cli", worker="w")
            q.finish(a.id)
            self.assertEqual(store.jobs[a.id].status, "done")
            self.assertEqual(store.jobs[a.id].finished_at, clock.t)
            b = q.enqueue("ben@example.com", "requirements")
            q.claim("claude-cli", worker="w")
            q.finish(b.id, error="8 échecs d'affilée")
            self.assertEqual(store.jobs[b.id].status, "failed")
            self.assertEqual(store.jobs[b.id].error, "8 échecs d'affilée")

    def test_progress_and_usage_accumulate(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, store, _c = _queue()
            job = q.enqueue("ben@example.com", "rescore")
            q.claim("claude-cli", worker="w")
            q.progress(job.id, {"planned": 1245, "scored": 300, "remaining": 945})
            st = llm.Stats(calls=15, input_tokens=30000, output_tokens=4000, cost_usd=0.05)
            q.record_usage(job.id, "claude-cli", "claude-haiku-4-5", st, billed=False)
            st2 = llm.Stats(calls=5, input_tokens=10000, output_tokens=1000, cost_usd=0.01)
            q.record_usage(job.id, "claude-cli", "claude-haiku-4-5", st2, billed=False)
        row = store.jobs[job.id]
        self.assertEqual(row.progress["scored"], 300)
        self.assertEqual(row.usage["calls"], 20)
        self.assertEqual(row.usage["input_tokens"], 40000)
        self.assertAlmostEqual(row.usage["cost_usd"], 0.06)
        self.assertEqual(row.usage["model"], "claude-haiku-4-5")
        self.assertEqual(len(store.usage), 2)
        self.assertEqual(store.usage[0]["user_email"], "ben@example.com")
        self.assertFalse(store.usage[0]["billed"])

    def test_job_ledger_persists_the_batch_state_on_the_job(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, store, _c = _queue()
            job = q.enqueue("alice@example.com", "rescore")
            ledger = JobLedger(q, job.id)
            self.assertIsNone(ledger.get())
            ledger.set({"batch_id": "msgbatch_1", "custom_ids": ["0", "1"]})
            self.assertEqual(store.jobs[job.id].batch["batch_id"], "msgbatch_1")
            self.assertEqual(ledger.get()["custom_ids"], ["0", "1"])
            ledger.set(None)
            self.assertIsNone(store.jobs[job.id].batch)

    def test_recent_jobs_for_a_user(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, clock = _queue()
            a = q.enqueue("ben@example.com", "rescore")
            clock.tick(1)
            b = q.enqueue("ben@example.com", "deadlines")
            q.enqueue("alice@example.com", "rescore")
            recent = q.recent("ben@example.com", limit=5)
        self.assertEqual([j.id for j in recent], [b.id, a.id])


class QuotaTests(unittest.TestCase):
    """Plafond par utilisateur AVANT l'appel (jobs sdk) : tokens du mois en cours
    contre KAIRO_LLM_MONTHLY_TOKEN_CAP (vide = illimité). Le propriétaire (claude-cli,
    non facturé) n'est jamais plafonné."""

    def test_no_cap_means_unlimited(self) -> None:
        with mock.patch.dict(os.environ, OWNER, clear=True):
            q, _s, _c = _queue()
            check_quota(q, "alice@example.com", "sdk")  # ne lève pas

    def test_cap_is_checked_on_the_current_month_for_sdk_only(self) -> None:
        with mock.patch.dict(
            os.environ, {**OWNER, "KAIRO_LLM_MONTHLY_TOKEN_CAP": "1000"}, clear=True
        ):
            q, _s, _c = _queue()
            job = q.enqueue("alice@example.com", "rescore")
            q.claim("sdk", worker="ci")
            st = llm.Stats(calls=1, input_tokens=900, output_tokens=200, cost_usd=0.001)
            q.record_usage(job.id, "sdk", "claude-haiku-4-5", st, billed=True)
            with self.assertRaises(QuotaExceeded):
                check_quota(q, "alice@example.com", "sdk")
            check_quota(q, "ben@example.com", "claude-cli")  # le propriétaire n'est pas plafonné


if __name__ == "__main__":
    unittest.main()
