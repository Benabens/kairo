"""Le worker du copilote face à une panne de réseau ou de base (incident du 13/10/2026).

Cette nuit-là la connexion du Mac est tombée huit heures. Le worker sortait à la première
erreur (`httpx.ConnectError` à la prise de tâche), launchd le relançait au bout de 15 s, il
ressortait : 1 743 relances, 9 Mo de traces. Ce que ces tests tiennent : la boucle ne sort pas ;
elle attend, de plus en plus longtemps, sans remplir le journal, reprend d'elle-même quand la
connexion revient, et s'arrête tout de suite quand on le lui demande. Pour les deux workers
(le Mac du propriétaire comme le service du cloud) : c'est la même boucle.
"""

from __future__ import annotations

import contextlib
import copy
import io
import unittest
from unittest import mock

import copilot_worker as worker
from tests.test_apply_pinterest import BANK, PROFILE


class ConnectError(Exception):
    """Ce que lève le client HTTP quand le réseau est tombé (nom d'hôte introuvable…)."""


class Loop:
    """Une boucle de worker sous contrôle : des passes qui échouent ou réussissent, un temps
    qui ne s'écoule pas, un arrêt décidé par l'essai."""

    def __init__(self, outcomes: list, *, stop_after: int | None = None) -> None:
        self.outcomes = list(outcomes)
        self.stop_after = len(self.outcomes) if stop_after is None else stop_after
        self.passes = 0
        self.waits: list[float] = []
        self.logs: list[str] = []

    def one_pass(self) -> int:
        self.passes += 1
        outcome = self.outcomes[self.passes - 1]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def run(self, **options) -> None:
        worker.serve(
            self.one_pass,
            lambda done: 0.2 if done else 10,
            wait=self.waits.append,
            stopped=lambda: self.passes >= self.stop_after,
            log=self.logs.append,
            **options,
        )


class OutageTests(unittest.TestCase):
    def test_the_loop_survives_an_outage_and_waits_longer_and_longer(self) -> None:
        down = [ConnectError("nodename nor servname provided")] * 8
        # (La dernière passe ne sert qu'à voir le repos d'avant : arrêt demandé, plus d'attente.)
        loop = Loop([*down, 0, 1, 0])
        loop.run()  # ne lève pas : le processus ne sort plus
        self.assertEqual(loop.passes, 11)
        # 2 s, 5 s, 15 s, 30 s, puis une minute au plus ; ensuite le rythme normal revient.
        self.assertEqual(loop.waits[:8], [2, 5, 15, 30, 60, 60, 60, 60])
        self.assertEqual(loop.waits[8:], [10, 0.2])

    def test_the_log_says_it_once_then_when_it_is_back_never_a_trace_per_attempt(self) -> None:
        loop = Loop([*[ConnectError("secret-dans-le-message")] * 8, 0])
        loop.run()
        self.assertEqual(len(loop.logs), 2, loop.logs)
        self.assertIn("passe interrompue (ConnectError)", loop.logs[0])
        self.assertIn("nouvel essai", loop.logs[0])
        self.assertIn("service rétabli", loop.logs[1])
        # Jamais le message d'une erreur : il peut citer une adresse ou une valeur.
        self.assertNotIn("secret-dans-le-message", "".join(loop.logs))

    def test_a_long_outage_is_recalled_from_time_to_time_not_forgotten(self) -> None:
        loop = Loop([ConnectError("x")] * 45)
        loop.run()
        # La première, puis un rappel toutes les vingt tentatives : la panne reste visible.
        self.assertEqual(len(loop.logs), 3, loop.logs)
        self.assertIn("20", loop.logs[1])

    def test_an_error_that_is_not_the_network_is_named_for_what_it_is(self) -> None:
        """La boucle survit à toute erreur d'une passe ; le journal ne dit pas « réseau » pour
        une erreur qui n'en est pas une — il nomme son type, c'est tout."""
        loop = Loop([KeyError("colonne"), 0])
        loop.run()
        self.assertIn("passe interrompue (KeyError)", loop.logs[0])
        self.assertNotIn("injoignable", "".join(loop.logs))
        self.assertNotIn("connexion", "".join(loop.logs))

    def test_after_it_is_back_the_next_outage_starts_short_again(self) -> None:
        loop = Loop([ConnectError("x"), ConnectError("x"), 0, ConnectError("x"), 0])
        loop.run()
        self.assertEqual(loop.waits, [2, 5, 10, 2])

    def test_a_stop_request_is_heard_at_once_no_further_attempt_no_further_wait(self) -> None:
        loop = Loop([ConnectError("x")] * 5, stop_after=1)
        loop.run()
        self.assertEqual((loop.passes, loop.waits), (1, []))

    def test_a_single_pass_says_its_failure(self) -> None:
        """`--once` (essai à la main, tests) : une passe unique ne maquille pas sa panne."""
        loop = Loop([ConnectError("x")])
        with self.assertRaises(ConnectError):
            loop.run(once=True)
        self.assertEqual(loop.waits, [])

    def test_the_wait_between_two_attempts_is_cut_short_by_a_stop_request(self) -> None:
        slept: list[float] = []
        with (
            mock.patch.object(worker, "_stop", False),
            mock.patch.object(
                worker.time, "sleep", lambda s: (slept.append(s), worker._request_stop())
            ),
        ):
            worker.wait_unless_stopped(60)
        # Une minute d'attente ne retarde pas l'arrêt d'une minute : il est relu chaque seconde.
        self.assertEqual(len(slept), 1)
        self.assertLessEqual(slept[0], 1)


class CommandLineOutageTests(unittest.TestCase):
    """La commande telle que launchd la lance : c'est par elle que le worker sortait."""

    def run_main(self, run_once, *, get_client=lambda *_a: object()) -> tuple[str, list[float]]:
        waits: list[float] = []

        def wait(seconds: float) -> None:
            waits.append(seconds)
            if len(waits) >= 4:
                worker._request_stop()

        out = io.StringIO()
        with (
            mock.patch("sys.argv", ["copilot_worker.py", "--no-llm"]),
            mock.patch.object(worker, "_stop", False),
            mock.patch.object(worker, "load_dotenv", lambda *_a, **_k: None),
            mock.patch.object(worker.signal, "signal", lambda *_a: None),
            mock.patch.object(worker.prof, "load_profile", lambda: copy.deepcopy(PROFILE)),
            mock.patch.object(worker.prof, "load_answer_bank", lambda: BANK),
            mock.patch.object(worker, "run_once", run_once),
            # Un remplissage vivant : sans lui, la passe ne prend rien (sonde unique au repos).
            mock.patch.object(worker, "_someone_is_filling", lambda _c: True),
            mock.patch.object(worker.db, "get_client", get_client),
            mock.patch.object(worker, "wait_unless_stopped", wait),
            contextlib.redirect_stdout(out),
        ):
            worker.main()
        return out.getvalue(), waits

    def test_the_network_down_at_claim_time_does_not_end_the_process(self) -> None:
        calls: list[int] = []

        def run_once(*_a, **_k) -> int:
            calls.append(1)
            raise ConnectError("nodename nor servname provided, or not known")

        out, waits = self.run_main(run_once)
        self.assertEqual(len(calls), 4)
        self.assertEqual(waits, [2, 5, 15, 30])
        self.assertIn("nouvel essai", out)
        self.assertNotIn("Traceback", out)

    def test_the_network_down_when_the_worker_starts_does_not_end_it_either(self) -> None:
        """Mac allumé hors ligne : le client de la file ne se crée pas — on attend, on réessaie."""
        attempts: list[int] = []

        def get_client(*_a):
            attempts.append(1)
            if len(attempts) < 3:
                raise ConnectError("Network is unreachable")
            return object()

        served: list[int] = []
        _out, waits = self.run_main(lambda *_a, **_k: served.append(1) or 0, get_client=get_client)
        self.assertEqual(waits[:2], [2, 5])
        self.assertGreaterEqual(len(served), 1)
