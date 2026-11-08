"""File `llm_job` (migrations 016 + 018) côté Python : enfilement, registre, cumuls.

Chantier backend LLM, point 7 — sur le schéma de la 016 (session « kairo »), qui garde
son cycle de vie dans `llm_worker.py` (réclamation atomique, waiting / done / failed).
Ici, ce que le worker et la CLI n'avaient pas :

- **enfilement idempotent** (`JobQueue.enqueue`) : un seul job OUVERT (queued | waiting |
  running) par utilisateur et par type — index unique partiel côté SQL (018), `find_open`
  ici ; l'app enfile par le RPC SQL `llm_job_enqueue` (même règle), la CI et Ben par
  `llm_enqueue.py` ;
- **registre Message Batches** (`JobLedger` → colonne `batch`) : reprise d'un lot si le
  process meurt (`scoring/batches.py`), branché par `enable_batch_mode` (jobs sdk) ;
- **cumuls** (`accumulate_usage`, `advance_progress`, fonctions pures) : ce que le worker
  pose dans `llm_job.usage` / `llm_job.progress` après chaque passe. Les lignes `llm_usage`
  (jobs FACTURÉS, quotas) restent écrites par `routing.record_usage_env` à la fin des
  scripts — jamais deux comptages.

Le magasin est un seam : `MemoryJobStore` (tests) et `SupabaseJobStore` (PostgREST,
service_role — workers et scraper). Plafonds : `routing.check_quota` (016/017).
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal, Protocol

JobKind = Literal[
    "score",
    "rescore",
    "deadlines",
    "requirements",
    "apply_plan",
    "research_read",
    "apply_policy_read",
]
JobStatus = Literal["queued", "waiting", "running", "done", "failed"]
JobBackend = Literal["claude-cli", "sdk"]
# Même liste que `llm_worker.KINDS` (commandes), le check du RPC 018 et `LlmJobKind` (app) —
# un test (`tests/test_jobs.py`) vérifie l'alignement Python.
JOB_KINDS: tuple[JobKind, ...] = (
    "score", "rescore", "deadlines", "requirements", "apply_plan", "research_read",
    "apply_policy_read",
)  # fmt: skip
OPEN_STATUSES: tuple[JobStatus, ...] = ("queued", "waiting", "running")
BATCH_MODE_ENV = "KAIRO_LLM_BATCH_MODE"
JOB_ID_ENV = "KAIRO_LLM_JOB_ID"


class DuplicateOpenJob(RuntimeError):
    """Un job ouvert existe déjà pour (utilisateur, type) — index unique partiel."""


@dataclass
class Job:
    id: str
    user_id: str
    kind: JobKind
    backend: JobBackend
    status: JobStatus = "queued"
    payload: dict = field(default_factory=dict)
    attempts: int = 0
    last_error: str | None = None
    run_after: datetime | None = None
    created_at: datetime | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    worker: str | None = None
    progress: dict | None = None
    usage: dict | None = None
    batch: dict | None = None

    def copy(self) -> Job:
        return Job(**asdict(self))


# --------------------------------------------------------------------------- #
# Magasins
# --------------------------------------------------------------------------- #
class JobStore(Protocol):
    def find_open(self, user_id: str, kind: str) -> Job | None: ...

    def insert(self, job: Job) -> Job: ...

    def get(self, job_id: str) -> Job | None: ...

    def update(self, job_id: str, **fields: Any) -> Job: ...

    def recent(self, user_id: str, limit: int) -> list[Job]: ...


def _epoch(dt: datetime | None) -> datetime:
    return dt or datetime.min.replace(tzinfo=UTC)


class MemoryJobStore:
    """Magasin en mémoire — même contrat que la base (index unique partiel compris)."""

    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}

    def find_open(self, user_id: str, kind: str) -> Job | None:
        opened = [
            j
            for j in self.jobs.values()
            if j.user_id == user_id and j.kind == kind and j.status in OPEN_STATUSES
        ]
        opened.sort(key=lambda j: _epoch(j.created_at))
        return opened[0].copy() if opened else None

    def insert(self, job: Job) -> Job:
        if self.find_open(job.user_id, job.kind) is not None:
            raise DuplicateOpenJob(job.kind)
        self.jobs[job.id] = job.copy()
        return job.copy()

    def get(self, job_id: str) -> Job | None:
        j = self.jobs.get(job_id)
        return j.copy() if j else None

    def update(self, job_id: str, **fields: Any) -> Job:
        j = self.jobs[job_id]
        for k, v in fields.items():
            setattr(j, k, v)
        return j.copy()

    def recent(self, user_id: str, limit: int) -> list[Job]:
        mine = [j for j in self.jobs.values() if j.user_id == user_id]
        mine.sort(key=lambda j: _epoch(j.created_at), reverse=True)
        return [j.copy() for j in mine[:limit]]


_JOB_COLUMNS = (
    "id,user_id,kind,payload,backend,status,attempts,last_error,run_after,created_at,"
    "started_at,finished_at,worker,progress,usage,batch"
)


def _parse_ts(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def job_from_row(row: dict) -> Job:
    return Job(
        id=str(row["id"]),
        user_id=str(row.get("user_id") or ""),
        kind=str(row.get("kind") or ""),
        backend=str(row.get("backend") or ""),
        status=str(row.get("status") or "queued"),
        payload=dict(row.get("payload") or {}),
        attempts=int(row.get("attempts") or 0),
        last_error=row.get("last_error"),
        run_after=_parse_ts(row.get("run_after")),
        created_at=_parse_ts(row.get("created_at")),
        started_at=_parse_ts(row.get("started_at")),
        finished_at=_parse_ts(row.get("finished_at")),
        worker=row.get("worker"),
        progress=row.get("progress"),
        usage=row.get("usage"),
        batch=row.get("batch"),
    )


def _row_value(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


class SupabaseJobStore:
    """PostgREST (client service_role : workers et scraper ; la RLS est contournée)."""

    def __init__(self, client: Any) -> None:
        self.client = client

    def _table(self) -> Any:
        return self.client.table("llm_job")

    def find_open(self, user_id: str, kind: str) -> Job | None:
        rows = (
            self._table()
            .select(_JOB_COLUMNS)
            .eq("user_id", user_id)
            .eq("kind", kind)
            .in_("status", list(OPEN_STATUSES))
            .order("created_at")
            .limit(1)
            .execute()
            .data
        )
        return job_from_row(rows[0]) if rows else None

    def insert(self, job: Job) -> Job:
        row = {k: _row_value(v) for k, v in asdict(job).items() if v is not None}
        try:
            data = self._table().insert(row).execute().data
        except Exception as exc:  # noqa: BLE001 — 23505 = index unique partiel (018)
            if "23505" in str(exc) or "llm_job_one_open_per_user_kind" in str(exc):
                raise DuplicateOpenJob(job.kind) from exc
            raise
        return job_from_row(data[0]) if data else job

    def get(self, job_id: str) -> Job | None:
        rows = self._table().select(_JOB_COLUMNS).eq("id", job_id).limit(1).execute().data
        return job_from_row(rows[0]) if rows else None

    def update(self, job_id: str, **fields: Any) -> Job:
        payload = {k: _row_value(v) for k, v in fields.items()}
        data = self._table().update(payload).eq("id", job_id).execute().data
        if not data:
            raise KeyError(job_id)
        return job_from_row(data[0])

    def recent(self, user_id: str, limit: int) -> list[Job]:
        rows = (
            self._table()
            .select(_JOB_COLUMNS)
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
            .data
        )
        return [job_from_row(r) for r in rows]


# --------------------------------------------------------------------------- #
# File
# --------------------------------------------------------------------------- #
class JobQueue:
    def __init__(
        self, store: JobStore, now: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self.store = store
        self.now = now

    def enqueue_or_existing(
        self, user_id: str, kind: JobKind, payload: dict | None = None, *, backend: JobBackend
    ) -> tuple[Job, bool]:
        """(job, créé ?) — le job ouvert existant (jamais écrasé), sinon un nouveau job.

        `backend` = `routing.backend_for(email)` décidé par l'appelant (qui connaît l'email).
        """
        if kind not in JOB_KINDS:
            raise ValueError(f"type de job inconnu : {kind!r} (attendu : {', '.join(JOB_KINDS)})")
        if not user_id:
            raise ValueError("utilisateur vide")
        existing = self.store.find_open(user_id, kind)
        if existing is not None:
            return existing, False
        now = self.now()
        job = Job(
            id=str(uuid.uuid4()),
            user_id=user_id,
            kind=kind,
            backend=backend,
            payload=dict(payload or {}),
            run_after=now,
            created_at=now,
        )
        try:
            return self.store.insert(job), True
        except DuplicateOpenJob:
            found = self.store.find_open(user_id, kind)
            return (found, False) if found is not None else (self.store.insert(job), True)

    def enqueue(
        self, user_id: str, kind: JobKind, payload: dict | None = None, *, backend: JobBackend
    ) -> Job:
        return self.enqueue_or_existing(user_id, kind, payload, backend=backend)[0]

    def recent(self, user_id: str, limit: int = 5) -> list[Job]:
        return self.store.recent(user_id, limit)

    def set_batch(self, job_id: str, state: dict | None) -> None:
        self.store.update(job_id, batch=state)

    def get_batch(self, job_id: str) -> dict | None:
        job = self.store.get(job_id)
        return dict(job.batch) if job and job.batch else None


_USAGE_COUNTERS = (
    "calls",
    "input_tokens",
    "output_tokens",
    "cache_read_tokens",
    "cache_write_tokens",
)


def accumulate_usage(total: dict | None, usage: dict) -> dict:
    """`llm_job.usage` + les compteurs d'une passe → nouveau cumul (fonction pure)."""
    out = dict(total or {})
    for key in _USAGE_COUNTERS:
        out[key] = int(out.get(key, 0)) + int(usage.get(key, 0) or 0)
    out["cost_usd"] = round(
        float(out.get("cost_usd", 0.0)) + float(usage.get("cost_usd", 0.0) or 0.0), 6
    )
    for key in ("model", "backend", "billed"):
        if usage.get(key) is not None:
            out[key] = usage[key]
    return out


def advance_progress(progress: dict | None, usage: dict) -> dict:
    """`llm_job.progress` après une passe : scored cumulé, planned / remaining = derniers vus."""
    out = dict(progress or {})
    out["scored"] = int(out.get("scored", 0)) + int(usage.get("scored", 0) or 0)
    for key in ("planned", "remaining"):
        if usage.get(key) is not None:
            out[key] = int(usage[key])
    out["passes"] = int(out.get("passes", 0)) + 1
    return out


class JobLedger:
    """Registre Message Batches (`scoring/batches.Ledger`) porté par la ligne du job."""

    def __init__(self, queue: JobQueue, job_id: str) -> None:
        self.queue = queue
        self.job_id = job_id

    def get(self) -> dict | None:
        return self.queue.get_batch(self.job_id)

    def set(self, state: dict | None) -> None:
        self.queue.set_batch(self.job_id, state)


# --------------------------------------------------------------------------- #
# Mode lot des scripts (worker sdk : KAIRO_LLM_BATCH_MODE=1, KAIRO_LLM_JOB_ID)
# --------------------------------------------------------------------------- #
BATCH_MAX_WAIT_ENV = "KAIRO_BATCH_MAX_WAIT_S"
# Sortie d'un script dont le lot Message Batches est soumis mais pas fini (EX_TEMPFAIL).
EX_PENDING = 75


def batch_mode_requested() -> bool:
    return (os.environ.get(BATCH_MODE_ENV) or "").strip() in ("1", "true", "yes")


def enable_batch_mode(llm_client: Any, db_client: Any, log: Callable[[str], None] = print) -> bool:
    """Branche l'API Message Batches sur un client sdk (jobs de masse) : le registre du
    lot est la ligne `llm_job` (reprise) quand KAIRO_LLM_JOB_ID est posé, sinon un
    registre en mémoire. Sans effet sur un backend non facturé (claude-cli, mock)."""
    from .batches import MemoryLedger, MessageBatchRunner

    backend = getattr(llm_client, "backend", None)
    if not batch_mode_requested() or backend is None or getattr(backend, "name", "") != "sdk":
        return False
    job_id = (os.environ.get(JOB_ID_ENV) or "").strip()
    if job_id and db_client is not None:
        ledger: Any = JobLedger(JobQueue(SupabaseJobStore(db_client)), job_id)
    else:
        ledger = MemoryLedger()
    # Worker en boucle : attente courte (KAIRO_BATCH_MAX_WAIT_S), puis BatchPending — le
    # job rend la main et reprend son lot au passage suivant.
    wait = (os.environ.get(BATCH_MAX_WAIT_ENV) or "").strip()
    extra = {"max_wait_s": float(wait)} if wait else {}
    llm_client.batch_runner = MessageBatchRunner(backend, ledger, log=log, **extra)
    log("  · mode lot : API Message Batches (moitié prix, reprise via le registre du job)")
    return True
