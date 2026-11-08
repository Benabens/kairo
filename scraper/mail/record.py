"""Ce qui part en base pour un message lu (`mail_record`, migration 155 ; `mail_discover`, 176)
— jamais le corps.

Domaine de l'expéditeur (pas son adresse), objet, date de réception, la lecture et sa citation
vérifiée, l'effet proposé (étape, dates, durée, plateforme, lien cité) et le rattachement. La
base décide ensuite du sort du message d'après l'état réel de la candidature.
"""

from __future__ import annotations

from mail.attach import Attachment
from mail.message import Message
from mail.proof import found_proof
from mail.read import Found, Reading


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


# Candidatures possibles d'un message, au plus (`mail_message_candidates_check`, 155) : les plus
# récemment touchées (`mail_candidates` les rend dans cet ordre). Un « rien à faire » de Pinterest
# rattaché à 14 cartes était refusé par la base (essai à blanc du 04/11).
MAX_CANDIDATES = 10


def _candidates(attachment: Attachment) -> list[str]:
    """Les candidatures possibles, la choisie d'abord (la base l'y ajouterait sinon)."""
    chosen = attachment.application_id
    rest = [c for c in attachment.candidates if c != chosen]
    return ([chosen] if chosen else []) + rest[: MAX_CANDIDATES - (1 if chosen else 0)]


def payload(msg: Message, attachment: Attachment, reading: Reading) -> dict:
    return {
        **_read(msg, reading),
        "application_id": attachment.application_id,
        "candidates": _candidates(attachment),
        # Sûr seulement si la lecture l'est ET l'expéditeur est prouvé pour cet employeur.
        "sure": reading.sure and attachment.trusted,
        "why": _why(reading, attachment),
        # Comment l'expéditeur est prouvé (`proof.KINDS`, migration 196) : pour l'audit.
        "sender_proof": attachment.proof,
    }


def found_payload(msg: Message, hit: Found, *, offer: str | None, proof: str | None) -> dict:
    """Une candidature trouvée (`mail_discover`, migration 176) : la lecture, l'employeur et
    l'intitulé CITÉS, l'offre prouvée et la preuve de l'employeur (`proof.KINDS`, gardée telle
    quelle depuis la 196 ; `found_proof` n'en garde que platform / domain). La base décide."""
    return {
        **_read(msg, hit.reading),
        "sure": hit.reading.sure,
        "why": hit.reading.why,
        "found_company": hit.company,
        "found_title": hit.title,
        "found_offer": offer,
        "found_proof": found_proof(proof),
        "sender_proof": proof,
    }


def _read(msg: Message, reading: Reading) -> dict:
    return {
        "channel": msg.channel,
        "message_key": msg.key,
        "received_at": msg.received_at.isoformat(),
        "sender_domain": msg.sender_domain,
        "subject": (msg.subject or "")[:200] or None,
        "reading": reading.reading,
        "quote": reading.quote,
        "step": reading.step,
        "step_day": _iso(reading.step_day),
        "step_at": _iso(reading.step_at),
        "due_day": _iso(reading.due_day),
        "due_at": _iso(reading.due_at),
        "duration_min": reading.duration_min,
        "platform": reading.platform,
        "link": reading.link,
        "in_process": reading.in_process,
    }


def _why(reading: Reading, attachment: Attachment) -> str | None:
    if reading.why == "sender":
        return "sender"  # non authentifié à la réception : le plus grave d'abord
    if reading.reading != "other" and not attachment.trusted:
        return "domain"
    return reading.why
