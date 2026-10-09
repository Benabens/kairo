"""API Message Batches — jobs de MASSE du backend sdk (chantier LLM, point 5).

Un job de masse (rescore, requirements, deadlines) d'un utilisateur externe ne fait
plus N appels directs : il soumet UN lot de requêtes (50 % moins cher), attend sa fin
(polling), récupère les résultats — et REPREND si le process meurt : l'id du lot est
persisté dans un registre (`Ledger`) dès sa création, avant tout polling. Le registre
de production est la ligne `llm_job` (colonne `batch`, `scoring/jobs.py`) ; les tests
utilisent `MemoryLedger`. Un registre qui ne décrit pas exactement les mêmes
`custom_id` est périmé et remplacé. Aucun résultat n'est réordonné par position :
tout est indexé par `custom_id` (les résultats arrivent dans n'importe quel ordre).

Le scan du jour (`score.py`) reste en appels directs : il doit répondre vite.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

from .backends import Completion, SDKBackend
from .models import BATCH_FACTOR

BATCH_DISCOUNT = BATCH_FACTOR  # tarif Message Batches : moitié prix sur tous les tokens
DEFAULT_POLL_S = 30.0
MAX_WAIT_S = 24 * 3600.0  # au-delà, l'API elle-même expire le lot


class BatchPending(TimeoutError):
    """Le lot est soumis mais pas encore terminé : rien n'a échoué. Le registre est
    conservé ; le worker repasse plus tard et sert les autres comptes entre-temps."""


@dataclass(slots=True)
class BatchItem:
    custom_id: str
    system: str
    user: str
    max_out: int
    schema: dict | None = None


@dataclass(slots=True)
class BatchError:
    """Résultat non exploitable d'UNE requête du lot : `kind` = errored | expired |
    canceled | missing (absente des résultats) | invalid (réponse inexploitable)."""

    kind: str
    message: str = ""
    # `invalid` seulement : la réponse a été reçue (et facturée) — ses compteurs.
    completion: Completion | None = None


class Ledger(Protocol):
    def get(self) -> dict | None: ...

    def set(self, state: dict | None) -> None: ...


class MemoryLedger:
    """Registre en mémoire (tests, usages sans base)."""

    def __init__(self, state: dict | None = None) -> None:
        self.state = state

    def get(self) -> dict | None:
        return self.state

    def set(self, state: dict | None) -> None:
        self.state = state


class MessageBatchRunner:
    def __init__(
        self,
        backend: SDKBackend,
        ledger: Ledger,
        poll_s: float = DEFAULT_POLL_S,
        sleep: Callable[[float], None] = time.sleep,
        max_wait_s: float = MAX_WAIT_S,
        log: Callable[[str], None] | None = None,
    ) -> None:
        self.backend = backend
        self.ledger = ledger
        self.poll_s = poll_s
        self.sleep = sleep
        self.max_wait_s = max_wait_s
        self.log = log or (lambda _m: None)

    @property
    def _batches(self) -> Any:
        return self.backend.client.messages.batches

    def run(self, items: list[BatchItem]) -> dict[str, Completion | BatchError]:
        """Soumet (ou reprend) le lot, attend sa fin, retourne {custom_id: résultat}."""
        ids = [it.custom_id for it in items]
        if len(set(ids)) != len(ids):
            raise ValueError("custom_id en double dans le lot")
        if not items:
            return {}
        state = self.ledger.get()
        if state and state.get("batch_id") and list(state.get("custom_ids") or []) == ids:
            batch_id = str(state["batch_id"])
            self.log(f"  · reprise du lot {batch_id} ({len(ids)} requêtes)")
        else:
            if state and state.get("batch_id"):
                # Un lot d'une AUTRE composition est encore au registre : il ne sera pas relu.
                # L'annuler arrête au moins ce qu'il lui reste à traiter (et à facturer).
                stale = str(state["batch_id"])
                try:
                    self._batches.cancel(stale)
                    self.log(f"  ‼ lot {stale} abandonné (composition différente) — annulé")
                except Exception as exc:  # noqa: BLE001 — déjà terminé, expiré, introuvable
                    self.log(f"  ‼ lot {stale} abandonné, annulation impossible : {exc}")
            batch = self._batches.create(
                requests=[
                    {
                        "custom_id": it.custom_id,
                        "params": self.backend.request_params(
                            it.system, it.user, it.max_out, it.schema
                        ),
                    }
                    for it in items
                ]
            )
            batch_id = str(batch.id)
            # Persisté AVANT d'attendre : si le process meurt, le prochain reprend.
            self.ledger.set(
                {
                    "batch_id": batch_id,
                    "custom_ids": ids,
                    "created_at": datetime.now(UTC).isoformat(),
                }
            )
            self.log(f"  · lot {batch_id} soumis ({len(ids)} requêtes)")
        self._wait(batch_id)
        schema_by_id = {it.custom_id: it.schema for it in items}
        out: dict[str, Completion | BatchError] = {}
        for r in self._batches.results(batch_id):
            cid = str(getattr(r, "custom_id", ""))
            if cid not in schema_by_id:
                continue
            res = r.result
            kind = str(getattr(res, "type", "") or "")
            if kind == "succeeded":
                try:
                    out[cid] = self.backend.completion_from_message(
                        res.message, schema_by_id[cid], discount=BATCH_DISCOUNT
                    )
                except Exception as exc:  # noqa: BLE001 — réponse inexploitable
                    out[cid] = BatchError(
                        "invalid",
                        f"{type(exc).__name__}: {exc}",
                        completion=getattr(exc, "completion", None),
                    )
            else:
                err = getattr(res, "error", None)
                out[cid] = BatchError(kind or "errored", str(getattr(err, "type", "") or ""))
        for cid in ids:
            out.setdefault(cid, BatchError("missing", "absent des résultats du lot"))
        self.ledger.set(None)  # consommé : un prochain run repart de zéro
        return out

    def _wait(self, batch_id: str) -> None:
        waited = 0.0
        while True:
            batch = self._batches.retrieve(batch_id)
            if getattr(batch, "processing_status", "") == "ended":
                return
            if waited >= self.max_wait_s:
                raise BatchPending(
                    f"lot {batch_id} toujours en cours après {waited:.0f} s — "
                    "registre conservé, un prochain run reprendra"
                )
            self.sleep(self.poll_s)
            waited += self.poll_s
