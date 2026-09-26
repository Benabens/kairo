"""File `llm_job` (migrations 016 + 018) côté Python : magasin, cycle de vie, registre.

Chantier backend LLM, point 7 — sur le schéma de la 016 (session « kairo ») :

- un job = (user_id, kind, payload, backend routé, status queued|waiting|running|done|failed,
  attempts, last_error, run_after…) ; la 018 ajoute progress / usage / batch / worker ;
- **idempotent** : un seul job OUVERT (queued | waiting | running) par utilisateur et par
  type — index unique partiel côté SQL, `find_open` ici ; l'app enfile par le RPC SQL
  `llm_job_enqueue` (même règle), le scraper / la CI par `llm_enqueue.py` ;
- un job dont le backend est indisponible **attend** (`retry_later` → `waiting`, même
  backend — jamais de bascule claude-cli → sdk) ;
- `llm_worker.py` réclame les jobs de SON backend (`claim`, atomique : UPDATE … WHERE
  status = 'queued'), pose la progression et le cumul d'usage (`progress`, `usage`), et
  porte le registre Message Batches (`JobLedger` → colonne `batch`, reprise si le process
  meurt). Les lignes `llm_usage` (jobs FACTURÉS, quotas) restent écrites par
  `routing.record_usage_env` à la fin des scripts — pas ici, pour ne jamais compter deux fois.

Le magasin est un seam : `MemoryJobStore` (tests) et `SupabaseJobStore` (PostgREST,
service_role — workers et scraper). Plafonds : `routing.check_quota` (016/017).
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

KINDS: tuple[str, ...] = ("score", "rescore", "deadlines", "requirements", "apply_plan")
OPEN_STATUSES: tuple[str, ...] = ("queued", "waiting", "running")
BATCH_MODE_ENV = "KAIRO_LLM_BATCH_MODE"
JOB_ID_ENV = "KAIRO_LLM_JOB_ID"


class DuplicateOpenJob(RuntimeError):
    """Un job ouvert existe déjà pour (utilisateur, type) — index unique partiel."""


@dataclass
class Job:
    id: str
    user_id: str
    kind: str
    backend: str
    status: str = "queued"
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

    def claim_next(
        self, backend: str, now: datetime, kinds: tuple[str, ...] | None, worker: str
    ) -> Job | None: ...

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
            j for j in self.jobs.values()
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

    def claim_next(
        self, backend: str, now: datetime, kinds: tuple[str, ...] | None, worker: str
    ) -> Job | None:
        ready = [
            j for j in self.jobs.values()
            if j.status in ("queued", "waiting") and j.backend == backend
            and (j.run_after is None or j.run_after <= now)
            and (kinds is None or j.kind in kinds)
        ]
        ready.sort(key=lambda j: (_epoch(j.created_at), j.id))
        if not ready:
            return None
        j = ready[0]
        j.status, j.attempts, j.started_at, j.worker = "running", j.attempts + 1, now, worker
        j.last_error = None
        return j.copy()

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

    def _table(self):
        return self.client.table("llm_job")

    def find_open(self, user_id: str, kind: str) -> Job | None:
        rows = (
            self._table().select(_JOB_COLUMNS)
            .eq("user_id", user_id).eq("kind", kind).in_("status", list(OPEN_STATUSES))
            .order("created_at").limit(1).execute().data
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

    def claim_next(
        self, backend: str, now: datetime, kinds: tuple[str, ...] | None, worker: str
    ) -> Job | None:
        q = (
            self._table().select(_JOB_COLUMNS)
            .in_("status", ["queued", "waiting"]).eq("backend", backend)
            .lte("run_after", now.isoformat())
        )
        if kinds:
            q = q.in_("kind", list(kinds))
        candidates = q.order("created_at").limit(5).execute().data
        for cand in candidates:
            # Atomique : un seul UPDATE … WHERE id = … AND status IN (queued, waiting) réussit.
            data = (
                self._table()
                .update({
                    "status": "running",
                    "attempts": int(cand.get("attempts") or 0) + 1,
                    "started_at": now.isoformat(),
                    "worker": worker,
                    "last_error": None,
                })
                .eq("id", cand["id"]).in_("status", ["queued", "waiting"])
                .execute().data
            )
            if data:
                return job_from_row(data[0])
        return None

    def update(self, job_id: str, **fields: Any) -> Job:
        payload = {k: _row_value(v) for k, v in fields.items()}
        data = self._table().update(payload).eq("id", job_id).execute().data
        if not data:
            raise KeyError(job_id)
        return job_from_row(data[0])

    def recent(self, user_id: str, limit: int) -> list[Job]:
        rows = (
            self._table().select(_JOB_COLUMNS).eq("user_id", user_id)
            .order("created_at", desc=True).limit(limit).execute().data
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

    def enqueue(
        self, user_id: str, kind: str, payload: dict | None = None, *, backend: str
    ) -> Job:
        """Le job ouvert existant (jamais écrasé), sinon un nouveau job.

        `backend` = `routing.backend_for(email)` décidé par l'appelant (qui connaît l'email).
        """
        if kind not in KINDS:
            raise ValueError(f"type de job inconnu : {kind!r} (attendu : {', '.join(KINDS)})")
        if not user_id:
            raise ValueError("utilisateur vide")
        existing = self.store.find_open(user_id, kind)
        if existing is not None:
            return existing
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
            return self.store.insert(job)
        except DuplicateOpenJob:
            found = self.store.find_open(user_id, kind)
            return found if found is not None else self.store.insert(job)

    def claim(
        self, backend: str, worker: str, kinds: tuple[str, ...] | None = None
    ) -> Job | None:
        return self.store.claim_next(backend, self.now(), kinds, worker)

    def get(self, job_id: str) -> Job | None:
        return self.store.get(job_id)

    def retry_later(self, job_id: str, error: str, delay_s: float) -> Job:
        """Le job ATTEND (statut `waiting`, même backend) avec un répit."""
        return self.store.update(
            job_id,
            status="waiting",
            run_after=self.now() + timedelta(seconds=delay_s),
            last_error=error,
            worker=None,
        )

    def finish(self, job_id: str, error: str | None = None) -> Job:
        return self.store.update(
            job_id,
            status="done" if error is None else "failed",
            finished_at=self.now(),
            last_error=error,
        )

    def progress(self, job_id: str, progress: dict) -> Job:
        return self.store.update(job_id, progress=dict(progress))

    def record_usage(self, job_id: str, usage: dict) -> Job:
        """Cumule les compteurs d'une passe (tous backends) dans `llm_job.usage`.

        `usage` = JSON écrit par le script (`--usage-json`, `llm.usage_summary`). Les
        lignes `llm_usage` (jobs facturés) sont écrites par le script lui-même.
        """
        job = self.store.get(job_id)
        if job is None:
            raise KeyError(job_id)
        return self.store.update(job_id, usage=accumulate_usage(job.usage, usage))

    def recent(self, user_id: str, limit: int = 5) -> list[Job]:
        return self.store.recent(user_id, limit)

    def set_batch(self, job_id: str, state: dict | None) -> None:
        self.store.update(job_id, batch=state)

    def get_batch(self, job_id: str) -> dict | None:
        job = self.store.get(job_id)
        return dict(job.batch) if job and job.batch else None


_USAGE_COUNTERS = (
    "calls", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"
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
    llm_client.batch_runner = MessageBatchRunner(backend, ledger, log=log)
    log("  · mode lot : API Message Batches (moitié prix, reprise via le registre du job)")
    return True
