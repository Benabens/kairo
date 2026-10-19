"""Une passe de lecture d'une boîte pour UN compte : ses candidatures, les messages de recruteurs
reçus depuis la dernière passe, la lecture de chacun, et `mail_record`.

Un message qui ne se rattache à aucune candidature n'est ni lu par le modèle ni gardé : il est
oublié dès la passe finie. Un message déjà en base (même empreinte) ne repart pas au modèle.
Rien du contenu d'un message n'est imprimé ni journalisé : seulement des nombres.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from mail import gmail, read
from mail.attach import Candidate, attach
from mail.message import Message
from mail.record import payload
from scoring.routing import BackendUnavailable, RoutingError

# Lectures par le modèle au plus par passe : le reste attend la suivante (le curseur s'arrête
# au dernier message lu).
LIMIT = 40


@dataclass(slots=True)
class Report:
    fetched: int = 0
    skipped: int = 0  # pas des messages de recruteurs (jamais lus par le modèle)
    already: int = 0
    read: int = 0
    recorded: int = 0
    failed: int = 0
    stopped: bool = False
    cursor: datetime | None = None
    error: str | None = None
    done: list[Message] = field(default_factory=list)


def candidates_of(sb, user_id: str) -> list[Candidate]:
    rows = sb.rpc("mail_candidates", {"p_user": user_id}).execute().data or []
    out = []
    for r in rows:
        last = r.get("last_event_at")
        out.append(
            Candidate(
                application_id=str(r["application_id"]),
                status=str(r.get("status") or ""),
                company=str(r.get("company") or ""),
                title=str(r.get("title") or ""),
                url=r.get("url"),
                keys=tuple(k for k in r.get("keys") or [] if k),
                domains=tuple(d for d in r.get("domains") or [] if d),
                last_event_at=datetime.fromisoformat(last) if isinstance(last, str) else None,
            )
        )
    return [c for c in out if c.keys]


def _already(sb, user_id: str, channel: str, keys: list[str]) -> set[str]:
    seen: set[str] = set()
    for i in range(0, len(keys), 100):
        chunk = keys[i : i + 100]
        rows = (
            sb.table("mail_message")
            .select("message_key")
            .eq("user_id", user_id)
            .eq("channel", channel)
            .in_("message_key", chunk)
            .execute()
            .data
            or []
        )
        seen |= {r["message_key"] for r in rows}
    return seen


def _fetch(box, cands: list[Candidate], since: datetime) -> list[Message]:
    ids: list[str] = []
    for q in gmail.queries(cands, since):
        ids += [i for i in box.list_ids(q) if i not in ids]
    return sorted((box.get(i) for i in ids), key=lambda m: m.received_at)


def read_all(
    sb,
    model,
    user_id: str,
    cands: list[Candidate],
    messages: list[Message],
    report: Report,
    *,
    channel: str,
    limit: int = LIMIT,
    dry_run: bool = False,
    unavailable: str = "Claude indisponible : lecture reportée à la prochaine passe",
) -> Report:
    """Lit des messages déjà récupérés, du plus ancien au plus récent. `report.done` : ceux
    dont on a fini (lus, déjà lus, hors candidatures, illisibles) — pas ceux laissés pour la
    passe suivante (limite atteinte, Claude indisponible)."""
    report.fetched += len(messages)
    known = _already(sb, user_id, channel, [m.key for m in messages])
    for m in messages:
        if m.key in known:
            report.already += 1
            report.cursor = m.received_at
            report.done.append(m)
            continue
        attachment = attach(m, cands)
        if attachment is None:
            report.skipped += 1
            report.cursor = m.received_at
            report.done.append(m)
            continue
        if report.read >= limit:
            break
        try:
            reading = read.read(model, m, attachment)
        except (BackendUnavailable, RoutingError):
            report.stopped = True
            report.error = unavailable
            break
        except Exception:  # noqa: BLE001 — réponse hors contrat : le message est compté, pas relu
            report.read += 1
            report.failed += 1
            report.cursor = m.received_at
            report.done.append(m)
            continue
        report.read += 1
        if not dry_run:
            sb.rpc(
                "mail_record", {"p_user": user_id, "p_msg": payload(m, attachment, reading)}
            ).execute()
            report.recorded += 1
        report.cursor = m.received_at
        report.done.append(m)
    return report


def finish(sb, user_id: str, channel: str, report: Report, *, dry_run: bool = False) -> Report:
    """Note la passe (`mail_seen`) : jusqu'où, et la dernière erreur en clair."""
    if report.failed and not report.error:
        s = "s" if report.failed > 1 else ""
        report.error = f"{report.failed} message{s} non lu{s} (réponse du modèle illisible)"
    if not dry_run:
        sb.rpc(
            "mail_seen",
            {
                "p_user": user_id,
                "p_channel": channel,
                "p_cursor": report.cursor.isoformat() if report.cursor else None,
                "p_error": report.error,
            },
        ).execute()
    return report


def run(
    sb,
    box,
    model,
    user_id: str,
    *,
    since: datetime,
    limit: int = LIMIT,
    channel: str = "gmail",
    dry_run: bool = False,
) -> Report:
    """Une passe sur la boîte Gmail du propriétaire."""
    report = Report()
    cands = candidates_of(sb, user_id)
    if cands:
        read_all(
            sb,
            model,
            user_id,
            cands,
            _fetch(box, cands, since),
            report,
            channel=channel,
            limit=limit,
            dry_run=dry_run,
            unavailable="Claude indisponible sur ce Mac : lecture reportée à la prochaine passe",
        )
    return finish(sb, user_id, channel, report, dry_run=dry_run)
