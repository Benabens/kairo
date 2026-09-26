"""Limiteur de concurrence GLOBAL, inter-processus, des appels LLM réels.

Pourquoi : dans la nuit du 25 au 26/09, `rescore.py` (3 workers) et
`requirements.py` (2 workers) tournaient en même temps que des builds — load 119
sur 11 cœurs — et chaque appel tapait la limite d'usage de l'abonnement. Les
`--workers` des scripts sont des plafonds LOCAUX ; le budget RÉEL est global :

- N slots = ``KAIRO_LLM_MAX_CONCURRENCY`` (défaut 2), **forcé à 1 sur batterie**
  (`pmset -g batt`, sondé au plus une fois par minute et par process ; sans
  `pmset` — Linux, CI — aucune restriction liée à la batterie) ;
- un slot = un verrou ``fcntl.flock`` sur ``~/.kairo/locks/llm-slot-{i}`` : il
  vaut pour TOUS les processus de la machine (rescore, deadlines, requirements,
  worker, scripts lancés à la main), et tombe de lui-même si le process meurt ;
- le client LLM (`scoring/llm.py`) prend un slot autour de CHAQUE appel réel,
  quel que soit le backend ; le mock n'en prend jamais.

`lower_priority()` abaisse la priorité du process (``os.nice(10)``) : les workers
`claude-cli` s'effacent devant le travail interactif.
"""

from __future__ import annotations

import contextlib
import fcntl
import os
import subprocess
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass

DEFAULT_SLOTS = 2
LOCK_DIR = os.path.expanduser("~/.kairo/locks")
BATTERY_TTL_S = 60.0
_ENV_SLOTS = "KAIRO_LLM_MAX_CONCURRENCY"


# --------------------------------------------------------------------------- #
# Batterie
# --------------------------------------------------------------------------- #
def parse_pmset(text: str) -> bool:
    """`pmset -g batt` → sur batterie ? (« Now drawing from 'Battery Power' »)."""
    return "Battery Power" in (text or "")


def _pmset() -> str:
    return subprocess.run(
        ["pmset", "-g", "batt"], capture_output=True, text=True, timeout=5
    ).stdout


class BatteryProbe:
    """Sonde `pmset` mise en cache : au plus un appel par ``ttl`` secondes et par process.

    Sans `pmset` (absent, en échec) : « pas sur batterie », donc pas de restriction.
    """

    def __init__(
        self,
        runner: Callable[[], str] | None = None,
        clock: Callable[[], float] = time.monotonic,
        ttl: float = BATTERY_TTL_S,
    ) -> None:
        self._runner = runner or _pmset
        self._clock = clock
        self._ttl = ttl
        self._checked_at: float | None = None
        self._value = False
        self._lock = threading.Lock()

    def on_battery(self) -> bool:
        with self._lock:
            now = self._clock()
            if self._checked_at is None or now - self._checked_at >= self._ttl:
                try:
                    self._value = parse_pmset(self._runner())
                except Exception:  # noqa: BLE001 — pmset absent ou en échec : aucune restriction
                    self._value = False
                self._checked_at = now
            return self._value


_PROBE = BatteryProbe()


def on_battery() -> bool:
    return _PROBE.on_battery()


def max_concurrency(battery: bool | None = None) -> int:
    """Nombre de slots : env (défaut 2, minimum 1), 1 sur batterie (`battery` None = sondée)."""
    if battery is None:
        battery = _PROBE.on_battery()
    if battery:
        return 1
    raw = (os.environ.get(_ENV_SLOTS) or "").strip()
    try:
        n = int(raw) if raw else DEFAULT_SLOTS
    except ValueError:
        n = DEFAULT_SLOTS
    return max(1, n)


# --------------------------------------------------------------------------- #
# Slots
# --------------------------------------------------------------------------- #
@dataclass(slots=True)
class LimiterConfig:
    lock_dir: str = LOCK_DIR
    # None = budget global courant (`max_concurrency()`), ré-évalué à chaque
    # acquisition : passer sur batterie ferme les slots > 0 aux nouveaux appels.
    slots: int | None = None
    poll_s: float = 0.2

    def n(self) -> int:
        return max(1, self.slots) if self.slots is not None else max_concurrency()


def _slot_path(cfg: LimiterConfig, i: int) -> str:
    return os.path.join(cfg.lock_dir, f"llm-slot-{i}")


def try_acquire_any(cfg: LimiterConfig) -> tuple[int, int] | None:
    """Tente chaque slot sans attendre ; retourne (slot, fd) ou None si tout est pris."""
    os.makedirs(cfg.lock_dir, exist_ok=True)
    for i in range(cfg.n()):
        fd = os.open(_slot_path(cfg, i), os.O_RDWR | os.O_CREAT, 0o644)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            continue
        return i, fd
    return None


def release(fd: int) -> None:
    try:
        fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)


@contextmanager
def llm_slot(cfg: LimiterConfig | None = None, timeout: float | None = None):
    """Prend un slot (attente active douce), le rend à la sortie du bloc."""
    cfg = cfg or LimiterConfig()
    deadline = None if timeout is None else time.monotonic() + timeout
    while True:
        got = try_acquire_any(cfg)
        if got is not None:
            break
        if deadline is not None and time.monotonic() >= deadline:
            raise TimeoutError(f"aucun slot LLM libre après {timeout} s ({cfg.lock_dir})")
        time.sleep(cfg.poll_s)
    slot, fd = got
    try:
        yield slot
    finally:
        release(fd)


def held_slots(cfg: LimiterConfig | None = None) -> list[int]:
    """Slots actuellement pris (pour les comptes-rendus) — sonde non bloquante."""
    cfg = cfg or LimiterConfig()
    busy: list[int] = []
    if not os.path.isdir(cfg.lock_dir):
        return busy
    for i in range(cfg.n()):
        path = _slot_path(cfg, i)
        if not os.path.exists(path):
            continue
        fd = os.open(path, os.O_RDWR)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            busy.append(i)
        else:
            fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)
    return busy


def effective_workers(requested: int, battery: bool | None = None) -> int:
    """`--workers` d'un script plafonné par le budget global (au moins 1)."""
    return max(1, min(max(1, requested), max_concurrency(battery)))


def workers_note(requested: int, effective: int) -> str:
    """« (3 demandés, budget global : 2) » quand le limiteur a rogné `--workers`, sinon rien."""
    if effective >= max(1, requested):
        return ""
    reason = "batterie" if on_battery() else "budget global"
    return f" ({requested} demandés, {reason} : {effective})"


# --------------------------------------------------------------------------- #
# Priorité du process
# --------------------------------------------------------------------------- #
_niced = False


def lower_priority(increment: int = 10) -> None:
    """`os.nice(increment)` une seule fois par process, jamais d'erreur bloquante."""
    global _niced
    if _niced or increment <= 0:
        return
    with contextlib.suppress(OSError):
        os.nice(increment)
    _niced = True
