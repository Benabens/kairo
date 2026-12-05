"""ops_sentry : ce qui part vers Sentry ne porte aucune donnée personnelle.

Le test de bout en bout passe par le vrai SDK, avec un transport qui garde les enveloppes au
lieu de les envoyer : on lit ce qui serait parti.
"""

from __future__ import annotations

import json
import os
import unittest
from unittest import mock

import sentry_sdk
from sentry_sdk.transport import Transport

import ops_sentry


class _Keep(Transport):
    def __init__(self, options=None) -> None:
        super().__init__(options)
        self.sent: list[dict] = []

    def capture_envelope(self, envelope) -> None:
        for item in envelope.items:
            if item.payload.json is not None:
                self.sent.append(item.payload.json)


class ScrubText(unittest.TestCase):
    def test_addresses_tokens_and_query_strings_are_erased(self) -> None:
        text = (
            "échec pour ada@example.org via "
            "https://app.kairocareer.app/auth/confirm?token_hash=abc "
            "clé sk-ant-api03-AAAAAAAAAAAAAAAA jwt eyJhbGciOiJI.eyJzdWIiOiIxMjM0.sig "
            "Bearer abcdefghijklmnop"
        )
        out = ops_sentry.scrub_text(text)
        for leak in (
            "ada@example.org",
            "token_hash",
            "sk-ant-api03",
            "eyJhbGciOiJI",
            "abcdefghijklmnop",
        ):
            self.assertNotIn(leak, out)
        self.assertIn("https://app.kairocareer.app/auth/confirm", out)

    def test_postgres_row_values_are_erased(self) -> None:
        text = (
            'new row violates check constraint "cv_len" Failing row contains (42, Ada Lovelace, '
            "CV (complet), ada)."
        )
        out = ops_sentry.scrub_text(text)
        self.assertNotIn("Lovelace", out)
        self.assertIn("check constraint", out)
        dup = "duplicate key value violates unique constraint\nDETAIL:  Key (email)=(x) exists."
        self.assertNotIn("Key (email)", ops_sentry.scrub_text(dup))


class EndToEnd(unittest.TestCase):
    def setUp(self) -> None:
        self.transport = _Keep()
        env = {
            "SENTRY_DSN": "https://k@o1.ingest.de.sentry.io/1",
            "RAILWAY_GIT_COMMIT_SHA": "abc123",
        }
        with mock.patch.dict(os.environ, env):
            real_init = sentry_sdk.init
            with mock.patch.object(
                sentry_sdk, "init", lambda **kw: real_init(transport=self.transport, **kw)
            ):
                self.assertTrue(ops_sentry.init("kairo-test"))
        ops_sentry._last_alert.clear()

    def tearDown(self) -> None:
        sentry_sdk.get_client().close()
        ops_sentry._ready = False

    def _sent(self) -> str:
        sentry_sdk.flush(2)
        return json.dumps(self.transport.sent, ensure_ascii=False)

    def test_an_exception_leaves_without_its_local_variables_or_the_address(self) -> None:
        cv = "Ada Lovelace — CV complet, ada@example.org, +41 79 000 00 00"  # noqa: F841
        try:
            raise ValueError("lecture impossible pour ada@example.org")
        except ValueError as exc:
            sentry_sdk.capture_exception(exc)
        sent = self._sent()
        self.assertIn("lecture impossible", sent)
        self.assertNotIn("ada@example.org", sent)
        self.assertNotIn("Lovelace", sent)
        self.assertIn("abc123", sent)  # release = SHA git
        self.assertIn("kairo-test", sent)  # tag service, pas le nom de la machine

    def test_a_breadcrumb_keeps_only_its_category(self) -> None:
        sentry_sdk.add_breadcrumb(category="db", message="select * where email = 'ada@example.org'")
        sentry_sdk.capture_message("panne")
        sent = self._sent()
        self.assertIn('"db"', sent)
        self.assertNotIn("ada@example.org", sent)

    def test_an_alert_is_sent_once_per_fingerprint_and_hour(self) -> None:
        fp = ["ia-spend", "2026-12", "80"]
        self.assertTrue(ops_sentry.alert("dépense à 80 %", fingerprint=fp, level="warning"))
        self.assertFalse(ops_sentry.alert("dépense à 81 %", fingerprint=fp, level="warning"))
        sent = self._sent()
        self.assertEqual(sent.count("dépense à 8"), 1)
        self.assertIn('"ia-spend"', sent)

    def test_nothing_happens_without_a_dsn(self) -> None:
        ops_sentry._ready = False
        with mock.patch.dict(os.environ, {"SENTRY_DSN": ""}):
            self.assertFalse(ops_sentry.init("kairo-test"))
        self.assertFalse(ops_sentry.alert("x", fingerprint=["x"]))


class SpendSteps(unittest.TestCase):
    """warn_spend : un palier par seuil franchi, le plus haut d'abord ; plafond à 0 = silence."""

    def _step(self, spent: float, cap: float = 50.0, **kw) -> tuple[int | None, list]:
        from scoring import routing

        with mock.patch.object(ops_sentry, "alert") as alert:
            step = routing.warn_spend(spent, cap, **kw)
        return step, alert.call_args_list

    def test_below_80_percent_nothing_is_sent(self) -> None:
        self.assertEqual(self._step(39.9), (None, []))

    def test_80_percent_is_a_warning_with_the_month_in_the_fingerprint(self) -> None:
        from datetime import UTC, datetime

        step, calls = self._step(41.0, now=datetime(2026, 12, 5, tzinfo=UTC))
        self.assertEqual(step, 80)
        self.assertEqual(calls[0].kwargs["fingerprint"], ["ia-spend", "2026-12", "80"])
        self.assertEqual(calls[0].kwargs["level"], "warning")

    def test_100_percent_is_an_error(self) -> None:
        step, calls = self._step(50.0)
        self.assertEqual(step, 100)
        self.assertEqual(calls[0].kwargs["level"], "error")

    def test_a_job_refused_by_the_cap_counts_as_100(self) -> None:
        self.assertEqual(self._step(45.0, reached=True)[0], 100)

    def test_a_zero_cap_means_ai_switched_off_on_purpose(self) -> None:
        self.assertEqual(self._step(3.0, cap=0.0), (None, []))


class QueueWatch(unittest.TestCase):
    def _client(self, count: int, rows: list[dict]) -> mock.Mock:
        query = mock.Mock()
        for name in ("select", "eq", "in_", "lte", "order", "limit"):
            getattr(query, name).return_value = query
        query.execute.return_value = mock.Mock(count=count, data=rows)
        client = mock.Mock()
        client.table.return_value = query
        return client

    def test_late_jobs_raise_one_alert(self) -> None:
        import llm_worker

        rows = [{"kind": "score", "run_after": "2026-12-05T08:00:00+00:00"}]
        with mock.patch.object(ops_sentry, "alert") as alert:
            late = llm_worker.watch_queue(self._client(3, rows), "sdk", log=lambda *_: None)
        self.assertEqual(late, 3)
        self.assertEqual(alert.call_args.kwargs["fingerprint"], ["llm-queue-late", "sdk"])

    def test_kinds_paused_by_a_switch_are_not_late(self) -> None:
        import llm_worker

        client = self._client(0, [])
        query = client.table.return_value
        query.not_ = query
        with mock.patch.object(ops_sentry, "alert"):
            llm_worker.watch_queue(client, "sdk", skip_kinds=("score",), log=lambda *_: None)
        query.in_.assert_any_call("kind", ["score"])

    def test_an_empty_queue_is_silent(self) -> None:
        import llm_worker

        with mock.patch.object(ops_sentry, "alert") as alert:
            self.assertEqual(llm_worker.watch_queue(self._client(0, []), "sdk", log=print), 0)
        alert.assert_not_called()

    def test_the_watch_round_also_checks_the_month_spend(self) -> None:
        import llm_worker
        from scoring import routing

        with (
            mock.patch.object(ops_sentry, "alert"),
            mock.patch.object(routing, "global_monthly_spend_usd", return_value=41.0),
            mock.patch.object(routing, "warn_spend") as warn,
        ):
            llm_worker.watch(self._client(0, []), "sdk", log=lambda *_: None)
        self.assertEqual(warn.call_args.args[0], 41.0)

    def test_an_idle_worker_keeps_watching(self) -> None:
        """Clé absente : le worker ne traite rien mais fait quand même le tour de surveillance."""
        import threading

        import llm_worker

        stop = threading.Event()
        rounds = []

        def one_round(*_args, **_kw) -> None:
            rounds.append(1)
            stop.set()

        with (
            mock.patch.object(llm_worker, "QUEUE_WATCH_MIN", 0),
            mock.patch.object(llm_worker.db, "get_client", return_value=object()),
            mock.patch.object(llm_worker, "paused_kinds", return_value=()),
            mock.patch.object(llm_worker, "watch", side_effect=one_round),
        ):
            llm_worker.watch_idle("sdk", stop, log=lambda *_: None)
        self.assertEqual(rounds, [1])


if __name__ == "__main__":
    unittest.main()
