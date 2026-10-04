"""Verrou de nightly_update.sh : un pid périmé ne bloque jamais la nuit suivante.

Le 02/10, le Mac a redémarré pendant l'étape 1/4 : ~/Library/Logs/kairo/nightly.pid est
resté (le `trap … EXIT` n'a pas tourné). `kill -0` suffisait pour un pid mort, mais après
un redémarrage le même numéro peut appartenir à un autre programme : la nuit se croyait
« déjà en cours ». Le verrou ne vaut que si ce pid est bien une instance de nightly_update.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "nightly_update.sh"


ZSH = Path("/bin/zsh")


# Le script est du zsh lancé par launchd sur le Mac ; un runner Linux n'a pas zsh.
@unittest.skipUnless(ZSH.exists(), "zsh absent (nightly_update.sh ne tourne que sur le Mac)")
class NightlyLockTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home = Path(tempfile.mkdtemp())
        self.logs = self.home / "Library" / "Logs" / "kairo"
        self.logs.mkdir(parents=True)
        self.pidfile = self.logs / "nightly.pid"
        # Copie isolée : le script fait `cd "$(dirname "$0")"` ; ici, aucune étape de la
        # nuit (llm_worker.py, rescore_all.sh…) n'existe, rien de réel ne peut partir.
        self.script = self.home / "nightly_update.sh"
        shutil.copy(SCRIPT, self.script)

    def run_lock(self) -> str:
        env = {**os.environ, "HOME": str(self.home), "KAIRO_NIGHTLY_LOCK_TEST": "1"}
        subprocess.run([str(ZSH), str(self.script)], env=env, timeout=30, check=True)
        return (self.logs / "nightly.log").read_text(encoding="utf-8")

    def test_a_dead_pid_does_not_block(self) -> None:
        dead = subprocess.Popen(["true"])
        dead.wait()
        self.pidfile.write_text(f"{dead.pid}\n")
        log = self.run_lock()
        self.assertIn("verrou pris", log)
        self.assertIn("pid périmé", log)

    def test_a_pid_reused_by_another_program_does_not_block(self) -> None:
        other = subprocess.Popen(["sleep", "30"])
        self.addCleanup(other.kill)
        self.pidfile.write_text(f"{other.pid}\n")
        log = self.run_lock()
        self.assertIn("verrou pris", log)
        self.assertNotIn("déjà en cours", log)

    def test_a_running_night_blocks_the_second_one(self) -> None:
        running = subprocess.Popen(["/bin/zsh", "-c", "exec -a nightly_update.sh sleep 30"])
        self.addCleanup(running.kill)
        time.sleep(0.3)
        self.pidfile.write_text(f"{running.pid}\n")
        log = self.run_lock()
        self.assertIn("déjà en cours", log)
        self.assertNotIn("verrou pris", log)


if __name__ == "__main__":
    unittest.main()
