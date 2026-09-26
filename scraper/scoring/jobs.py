"""File de jobs LLM (`llm_job`, migration 016) et comptage d'usage (`llm_usage`).

Chantier LLM, point 7 — décision de Ben (PROMPT-LLM-ROUTING.md) :

- un job porte l'utilisateur, le type (rescore / requirements / deadlines), son
  backend ROUTÉ à l'enfilement (`routing.backend_for`), un statut, des tentatives ;
- **idempotent** : un seul job ouvert (queued | running) par utilisateur et par
  type — garanti en base par un index unique partiel, et ici par `find_open` ;
- un job dont le backend est indisponible **attend** (`retry_later` : répit,
  même backend — jamais de bascule claude-cli → sdk) ;
- le worker (`llm_worker.py`) réclame les jobs de SON backend (`claim`, atomique :
  UPDATE … WHERE status = 'queued'), pose la progression, l'usage, et le registre
  Message Batches (`JobLedger`, reprise si le process meurt) ;
- `llm_usage` compte tokens et coût par utilisateur ; `check_quota` applique un
  plafond mensuel AVANT l'appel pour les jobs facturés (sdk) —
  `KAIRO_LLM_MONTHLY_TOKEN_CAP`, vide = illimité (prix / quotas : à décider par Ben).

Le magasin est un seam : `MemoryJobStore` (tests) et `SupabaseJobStore` (PostgREST,
service_role — les workers et le scraper). L'app (Vercel) n'utilise pas ce module :
elle enfile par le RPC SQL `llm_job_enqueue` (même règle d'idempotence).
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any, Protocol

from . import routing

KINDS: tuple[str, ...] = ("rescore", "requirements", "deadlines")
OPEN_STATUSES: tuple[str, ...] = ("queued", "running")
QUOTA_ENV = "KAIRO_LLM_MONTHLY_TOKEN_CAP"


class DuplicateOpenJob(RuntimeError):
    """Un job ouvert existe déjà pour (utilisateur, type) — index unique partiel."""


class QuotaExceeded(RuntimeError):
    """Plafond mensuel de tokens atteint pour cet utilisateur (jobs facturés)."""


@dataclass
class Job:
    id: str
    user_email: str
    kind: str
    backend: str
    status: str = "queued"
    payload: dict = field(default_factory=dict)
    attempts: int = 0
    run_after: datetime | None = None
    created_at: datetime | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    worker: str | None = None
    error: str | None = None
    batch: dict | None = None
    progress: dict | None = None
    usage: dict | None = None
    user_id: str | None = None

    def copy(self) -> Job:
        return Job(**asdict(self))


# --------------------------------------------------------------------------- #
# Magasins
# --------------------------------------------------------------------------- #
class JobStore(Protocol):
    def find_open(self, user_email: str, kind: str) -> Job | None: ...

    def insert(self, job: Job) -> Job: ...

    def get(self, job_id: str) -> Job | None: ...

    def claim_next(
        self, backend: str, now: datetime, kinds: tuple[str, ...] | None, worker: str
    ) -> Job | None: ...

    def update(self, job_id: str, **fields: Any) -> Job: ...

    def recent(self, user_email: str, limit: int) -> list[Job]: ...

    def insert_usage(self, row: dict) -> None: ...

    def usage_tokens_since(self, user_email: str, since: datetime, backend: str) -> int: ...


class MemoryJobStore:
    """Magasin en mémoire — même contrat que la base (index unique partiel compris)."""

    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self.usage: list[dict] = []

    def find_open(self, user_email: str, kind: str) -> Job | None:
        opened = [
            j for j in self.jobs.values()
            if j.user_email == user_email and j.kind == kind and j.status in OPEN_STATUSES
        ]
        opened.sort(key=lambda j: j.created_at or datetime.min.replace(tzinfo=UTC))
        return opened[0].copy() if opened else None

    def insert(self, job: Job) -> Job:
        if self.find_open(job.user_email, job.kind) is not None:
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
            if j.status == "queued" and j.backend == backend
            and (j.run_after is None or j.run_after <= now)
            and (kinds is None or j.kind in kinds)
        ]
        ready.sort(key=lambda j: (j.created_at or now, j.id))
        if not ready:
            return None
        j = ready[0]
        j.status, j.attempts, j.started_at, j.worker = "running", j.attempts + 1, now, worker
        return j.copy()

    def update(self, job_id: str, **fields: Any) -> Job:
        j = self.jobs[job_id]
        for k, v in fields.items():
            setattr(j, k, v)
        return j.copy()

    def recent(self, user_email: str, limit: int) -> list[Job]:
        mine = [j for j in self.jobs.values() if j.user_email == user_email]
        mine.sort(key=lambda j: j.created_at or datetime.min.replace(tzinfo=UTC), reverse=True)
        return [j.copy() for j in mine[:limit]]

    def insert_usage(self, row: dict) -> None:
        self.usage.append(dict(row))

    def usage_tokens_since(self, user_email: str, since: datetime, backend: str) -> int:
        return sum(
            int(r.get("input_tokens", 0)) + int(r.get("output_tokens", 0))
            for r in self.usage
            if r.get("user_email") == user_email and r.get("backend") == backend
            and datetime.fromisoformat(r["created_at"]) >= since
        )


_TS_FIELDS = ("run_after", "created_at", "started_at", "finished_at")
_JOB_COLUMNS = (
    "id,user_id,user_email,kind,payload,backend,status,attempts,run_after,started_at,"
    "finished_at,worker,error,batch,progress,usage,created_at"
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
        user_email=str(row.get("user_email") or ""),
        kind=str(row.get("kind") or ""),
        backend=str(row.get("backend") or ""),
        status=str(row.get("status") or "queued"),
        payload=dict(row.get("payload") or {}),
        attempts=int(row.get("attempts") or 0),
        run_after=_parse_ts(row.get("run_after")),
        created_at=_parse_ts(row.get("created_at")),
        started_at=_parse_ts(row.get("started_at")),
        finished_at=_parse_ts(row.get("finished_at")),
        worker=row.get("worker"),
        error=row.get("error"),
        batch=row.get("batch"),
        progress=row.get("progress"),
        usage=row.get("usage"),
        user_id=row.get("user_id"),
    )


def _row_value(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


class SupabaseJobStore:
    """PostgREST (client service_role : workers et scraper ; la RLS est contournée)."""

    def __init__(self, client: Any) -> None:
        self.client = client

    def _table(self):
        return self.client.table("llm_job")

    def find_open(self, user_email: str, kind: str) -> Job | None:
        rows = (
            self._table().select(_JOB_COLUMNS)
            .eq("user_email", user_email).eq("kind", kind).in_("status", list(OPEN_STATUSES))
            .order("created_at").limit(1).execute().data
        )
        return job_from_row(rows[0]) if rows else None

    def insert(self, job: Job) -> Job:
        row = {k: _row_value(v) for k, v in asdict(job).items() if v is not None}
        try:
            data = self._table().insert(row).execute().data
        except Exception as exc:  # noqa: BLE001 — 23505 = index unique partiel
            if "23505" in str(exc) or "llm_job_one_open_per_user_kind" in str(exc):
                raise DuplicateOpenJob(job.kind) from exc
            raise
        return job_from_row(data[0])

    def get(self, job_id: str) -> Job | None:
        rows = self._table().select(_JOB_COLUMNS).eq("id", job_id).limit(1).execute().data
        return job_from_row(rows[0]) if rows else None

    def claim_next(
        self, backend: str, now: datetime, kinds: tuple[str, ...] | None, worker: str
    ) -> Job | None:
        q = (
            self._table().select(_JOB_COLUMNS)
            .eq("status", "queued").eq("backend", backend).lte("run_after", now.isoformat())
        )
        if kinds:
            q = q.in_("kind", list(kinds))
        candidates = q.order("created_at").limit(5).execute().data
        for cand in candidates:
            # Atomique : un seul UPDATE … WHERE id = … AND status = 'queued' peut réussir.
            data = (
                self._table()
                .update({
                    "status": "running",
                    "attempts": int(cand.get("attempts") or 0) + 1,
                    "started_at": now.isoformat(),
                    "worker": worker,
                    "error": None,
                })
                .eq("id", cand["id"]).eq("status", "queued")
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

    def recent(self, user_email: str, limit: int) -> list[Job]:
        rows = (
            self._table().select(_JOB_COLUMNS).eq("user_email", user_email)
            .order("created_at", desc=True).limit(limit).execute().data
        )
        return [job_from_row(r) for r in rows]

    def insert_usage(self, row: dict) -> None:
        self.client.table("llm_usage").insert(row).execute()

    def usage_tokens_since(self, user_email: str, since: datetime, backend: str) -> int:
        rows = (
            self.client.table("llm_usage").select("input_tokens,output_tokens")
            .eq("user_email", user_email).eq("backend", backend)
            .gte("created_at", since.isoformat()).execute().data
        )
        return sum(int(r.get("input_tokens") or 0) + int(r.get("output_tokens") or 0) for r in rows)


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
        self, user_email: str, kind: str, payload: dict | None = None, backend: str | None = None
    ) -> Job:
        """Le job ouvert existant (jamais écrasé), sinon un nouveau job routé."""
        if kind not in KINDS:
            raise ValueError(f"type de job inconnu : {kind!r} (attendu : {', '.join(KINDS)})")
        email = (user_email or "").strip().lower()
        if not email:
            raise ValueError("utilisateur vide")
        existing = self.store.find_open(email, kind)
        if existing is not None:
            return existing
        now = self.now()
        job = Job(
            id=str(uuid.uuid4()),
            user_email=email,
            kind=kind,
            backend=backend or routing.backend_for(email),
            payload=dict(payload or {}),
            run_after=now,
            created_at=now,
        )
        try:
            return self.store.insert(job)
        except DuplicateOpenJob:
            found = self.store.find_open(email, kind)
            if found is None:  # course improbable : le job ouvert vient de se fermer
                return self.store.insert(job)
            return found

    def claim(
        self, backend: str, worker: str, kinds: tuple[str, ...] | None = None
    ) -> Job | None:
        return self.store.claim_next(backend, self.now(), kinds, worker)

    def get(self, job_id: str) -> Job | None:
        return self.store.get(job_id)

    def retry_later(self, job_id: str, error: str, delay_s: float) -> Job:
        """Le job ATTEND (même backend) : remis en file avec un répit."""
        from datetime import timedelta

        return self.store.update(
            job_id,
            status="queued",
            run_after=self.now() + timedelta(seconds=delay_s),
            error=error,
            worker=None,
        )

    def finish(self, job_id: str, error: str | None = None) -> Job:
        return self.store.update(
            job_id,
            status="done" if error is None else "failed",
            finished_at=self.now(),
            error=error,
        )

    def progress(self, job_id: str, progress: dict) -> Job:
        return self.store.update(job_id, progress=dict(progress))

    def record_usage(
        self,
        job_id: str,
        backend: str,
        model: str,
        stats: Any,
        *,
        billed: bool,
        note: str | None = None,
    ) -> Job:
        """Une ligne `llm_usage` + cumul sur le job (`usage`)."""
        job = self.store.get(job_id)
        if job is None:
            raise KeyError(job_id)
        row = {
            "job_id": job_id,
            "user_email": job.user_email,
            "backend": backend,
            "model": model,
            "calls": int(getattr(stats, "calls", 0)),
            "input_tokens": int(getattr(stats, "input_tokens", 0)),
            "output_tokens": int(getattr(stats, "output_tokens", 0)),
            "cache_read_tokens": int(getattr(stats, "cache_read_tokens", 0)),
            "cache_write_tokens": int(getattr(stats, "cache_write_tokens", 0)),
            "cost_usd": round(float(getattr(stats, "cost_usd", 0.0)), 6),
            "billed": bool(billed),
            "note": note,
            "created_at": self.now().isoformat(),
        }
        self.store.insert_usage(row)
        total = dict(job.usage or {})
        for key in (
            "calls", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"
        ):
            total[key] = int(total.get(key, 0)) + row[key]
        total["cost_usd"] = round(float(total.get("cost_usd", 0.0)) + row["cost_usd"], 6)
        total["model"] = model
        total["backend"] = backend
        total["billed"] = bool(billed)
        return self.store.update(job_id, usage=total)

    def recent(self, user_email: str, limit: int = 5) -> list[Job]:
        return self.store.recent((user_email or "").strip().lower(), limit)

    def set_batch(self, job_id: str, state: dict | None) -> None:
        self.store.update(job_id, batch=state)

    def get_batch(self, job_id: str) -> dict | None:
        job = self.store.get(job_id)
        return dict(job.batch) if job and job.batch else None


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
# Quota (jobs facturés)
# --------------------------------------------------------------------------- #
def monthly_token_cap() -> int | None:
    raw = (os.environ.get(QUOTA_ENV) or "").strip()
    if not raw:
        return None
    try:
        return max(0, int(raw))
    except ValueError:
        return None


def check_quota(
    queue: JobQueue, user_email: str, backend: str, now: datetime | None = None
) -> None:
    """Plafond mensuel (tokens entrée + sortie) des jobs FACTURÉS, vérifié AVANT l'appel.
    Le propriétaire (claude-cli, abonnement) n'est jamais plafonné."""
    if backend != routing.SDK:
        return
    cap = monthly_token_cap()
    if cap is None:
        return
    now = now or queue.now()
    since = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    used = queue.store.usage_tokens_since((user_email or "").strip().lower(), since, backend)
    if used >= cap:
        raise QuotaExceeded(
            f"{user_email} : {used} tokens ce mois-ci ≥ plafond {cap} ({QUOTA_ENV}) — job différé"
        )


# --------------------------------------------------------------------------- #
# Mode lot des scripts (worker sdk : KAIRO_LLM_BATCH_MODE=1, KAIRO_LLM_JOB_ID)
# --------------------------------------------------------------------------- #
BATCH_MODE_ENV = "KAIRO_LLM_BATCH_MODE"
JOB_ID_ENV = "KAIRO_LLM_JOB_ID"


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
