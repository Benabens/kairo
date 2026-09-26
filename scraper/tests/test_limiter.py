"""Limiteur de concurrence GLOBAL, inter-processus (chantier LLM, point 2).

Constat du 26/09 : rescore.py (3 workers) + requirements.py (2 workers) + des builds
en parallèle → load 119 sur 11 cœurs. Désormais tout appel LLM RÉEL (tous backends
réels, tous processus) prend un des N slots (`fcntl.flock` sur
`~/.kairo/locks/llm-slot-{i}`) ; N = KAIRO_LLM_MAX_CONCURRENCY (défaut 2), forcé à 1
sur batterie (`pmset -g batt`, au plus un appel par process toutes les 60 s ; sans
pmset = pas de restriction). Les `--workers` des scripts restent des plafonds locaux
qui ne dépassent jamais le budget global."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import textwrap
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from scoring import limiter
from scoring.limiter import (
    BatteryProbe,
    LimiterConfig,
    llm_slot,
    max_concurrency,
    parse_pmset,
)

AC = (
    "Now drawing from 'AC Power'\n"
    " -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true\n"
)
BATT = (
    "Now drawing from 'Battery Power'\n"
    " -InternalBattery-0 (id=1)\t76%; discharging; 3:09 remaining present: true\n"
)


class ConfigTests(unittest.TestCase):
    def test_default_is_two_slots(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(max_concurrency(on_battery=False), 2)

    def test_env_overrides_and_is_at_least_one(self) -> None:
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MAX_CONCURRENCY": "4"}):
            self.assertEqual(max_concurrency(on_battery=False), 4)
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MAX_CONCURRENCY": "0"}):
            self.assertEqual(max_concurrency(on_battery=False), 1)
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MAX_CONCURRENCY": "abc"}):
            self.assertEqual(max_concurrency(on_battery=False), 2)

    def test_battery_forces_one_slot(self) -> None:
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MAX_CONCURRENCY": "4"}):
            self.assertEqual(max_concurrency(on_battery=True), 1)


class BatteryTests(unittest.TestCase):
    def test_parse_pmset(self) -> None:
        self.assertTrue(parse_pmset(BATT))
        self.assertFalse(parse_pmset(AC))
        self.assertFalse(parse_pmset(""))

    def test_pmset_is_called_at_most_once_per_minute_per_process(self) -> None:
        calls: list[float] = []
        clock = {"t": 1000.0}

        def runner():
            calls.append(clock["t"])
            return BATT

        probe = BatteryProbe(runner=runner, clock=lambda: clock["t"], ttl=60.0)
        self.assertTrue(probe.on_battery())
        clock["t"] += 30
        self.assertTrue(probe.on_battery())
        self.assertEqual(len(calls), 1)  # réponse en cache
        clock["t"] += 31
        self.assertTrue(probe.on_battery())
        self.assertEqual(len(calls), 2)  # 61 s plus tard : re-sondé

    def test_without_pmset_there_is_no_restriction(self) -> None:
        def runner():
            raise FileNotFoundError("pmset")

        probe = BatteryProbe(runner=runner, clock=lambda: 0.0)
        self.assertFalse(probe.on_battery())


WORKER = textwrap.dedent(
    """
    import json, os, sys, time
    sys.path.insert(0, os.environ["KAIRO_SRC"])
    from scoring.limiter import LimiterConfig, llm_slot
    cfg = LimiterConfig(lock_dir=os.environ["LOCK_DIR"], slots=int(os.environ["SLOTS"]))
    with llm_slot(cfg) as slot:
        t0 = time.monotonic()
        time.sleep(0.4)
        t1 = time.monotonic()
    print(json.dumps({"slot": slot, "start": t0, "end": t1}))
    """
)


def _run_workers(n: int, slots: int, lock_dir: str) -> list[dict]:
    env = {
        **os.environ,
        "KAIRO_SRC": str(Path(__file__).resolve().parents[1]),
        "LOCK_DIR": lock_dir,
        "SLOTS": str(slots),
    }
    procs = [
        subprocess.Popen(
            [sys.executable, "-c", WORKER], env=env, stdout=subprocess.PIPE, text=True
        )
        for _ in range(n)
    ]
    out = []
    for p in procs:
        stdout, _ = p.communicate(timeout=30)
        assert p.returncode == 0, stdout
        out.append(json.loads(stdout.strip().splitlines()[-1]))
    return out


def _max_overlap(intervals: list[tuple[float, float]]) -> int:
    events = sorted([(s, 1) for s, _ in intervals] + [(e, -1) for _, e in intervals])
    cur = best = 0
    for _, d in events:
        cur += d
        best = max(best, cur)
    return best


class InterProcessTests(unittest.TestCase):
    def test_one_slot_serializes_three_processes(self) -> None:
        with TemporaryDirectory() as tmp:
            runs = _run_workers(3, 1, tmp)
        self.assertEqual({r["slot"] for r in runs}, {0})
        self.assertEqual(_max_overlap([(r["start"], r["end"]) for r in runs]), 1)

    def test_two_slots_allow_two_processes_at_once_never_three(self) -> None:
        with TemporaryDirectory() as tmp:
            runs = _run_workers(3, 2, tmp)
        self.assertLessEqual(_max_overlap([(r["start"], r["end"]) for r in runs]), 2)
        self.assertEqual({r["slot"] for r in runs} <= {0, 1}, True)

    def test_lock_files_live_in_the_lock_dir(self) -> None:
        with TemporaryDirectory() as tmp:
            cfg = LimiterConfig(lock_dir=os.path.join(tmp, "locks"), slots=2)
            with llm_slot(cfg) as slot:
                self.assertIn(slot, (0, 1))
                self.assertTrue(os.path.exists(os.path.join(tmp, "locks", f"llm-slot-{slot}")))


class ClientIntegrationTests(unittest.TestCase):
    """Tout appel LLM réel du client passe par un slot ; le mock n'en prend jamais."""

    def test_real_backend_holds_a_slot_during_the_call(self) -> None:
        from scoring import llm
        from scoring.backends import Completion

        with TemporaryDirectory() as tmp:
            cfg = LimiterConfig(lock_dir=tmp, slots=1)
            held: list[bool] = []

            class Probe:
                name, real, billed, mode = "probe", True, False, "sonde"

                def complete(self, system, user, max_out, schema=None):
                    # Pendant l'appel, le slot 0 est pris : un second acquéreur doit échouer.
                    held.append(limiter.try_acquire_any(cfg) is None)
                    return Completion(text="[]", input_tokens=1, output_tokens=1)

            client = llm.LLMClient("m", backend=Probe(), limiter_config=cfg)
            client.complete("s", "u")
            self.assertEqual(held, [True])
            self.assertIsNotNone(limiter.try_acquire_any(cfg))  # libéré après l'appel

    def test_mock_backend_takes_no_slot(self) -> None:
        from scoring import llm

        with TemporaryDirectory() as tmp:
            cfg = LimiterConfig(lock_dir=tmp, slots=1)
            client = llm.MockClient("m")
            client.limiter_config = cfg
            with llm_slot(cfg):  # le seul slot est pris par quelqu'un d'autre…
                scored = client.score_batch({}, [{"title": "x", "kind": "job"}], [[]])
            self.assertEqual(len(scored), 1)  # …et le mock répond quand même, sans attendre


if __name__ == "__main__":
    unittest.main()


class WorkersAndPriorityTests(unittest.TestCase):
    def test_workers_never_exceed_the_global_budget(self) -> None:
        from scoring.limiter import effective_workers

        with mock.patch.dict(os.environ, {"KAIRO_LLM_MAX_CONCURRENCY": "2"}):
            self.assertEqual(effective_workers(3, on_battery=False), 2)
            self.assertEqual(effective_workers(1, on_battery=False), 1)
            self.assertEqual(effective_workers(0, on_battery=False), 1)
            self.assertEqual(effective_workers(3, on_battery=True), 1)

    def test_claude_cli_client_lowers_the_process_priority_once(self) -> None:
        from scoring import limiter as lim
        from scoring import llm

        with mock.patch.object(os, "nice", return_value=10) as nice, mock.patch.object(
            lim, "_niced", False
        ):
            llm.ClaudeCLIClient("m", binary="/bin/claude")
            llm.ClaudeCLIClient("m", binary="/bin/claude")
        nice.assert_called_once_with(10)
