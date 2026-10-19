"""Ce qui part en base pour un message lu (`mail_record`, migration 155) — jamais le corps.

Domaine de l'expéditeur (pas son adresse), objet, date de réception, la lecture et sa citation
vérifiée, l'effet proposé (étape, dates, durée, plateforme, lien cité) et le rattachement. La
base décide ensuite du sort du message d'après l'état réel de la candidature.
"""

from __future__ import annotations

from mail.attach import Attachment
from mail.message import Message
from mail.read import Reading


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def payload(msg: Message, attachment: Attachment, reading: Reading) -> dict:
    return {
        "channel": msg.channel,
        "message_key": msg.key,
        "received_at": msg.received_at.isoformat(),
        "sender_domain": msg.sender_domain,
        "subject": (msg.subject or "")[:200] or None,
        "reading": reading.reading,
        "quote": reading.quote,
        "application_id": attachment.application_id,
        "candidates": list(attachment.candidates),
        "step": reading.step,
        "step_day": _iso(reading.step_day),
        "step_at": _iso(reading.step_at),
        "due_day": _iso(reading.due_day),
        "due_at": _iso(reading.due_at),
        "duration_min": reading.duration_min,
        "platform": reading.platform,
        "link": reading.link,
        "in_process": reading.in_process,
        "sure": reading.sure,
        "why": reading.why,
    }
