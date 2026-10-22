"""L'adresse de suivi (migration 156) : les messages qu'une personne fait suivre à Kairo.

Resend reçoit le message et appelle le webhook de l'app, qui ne met en file que son
identifiant. Ici, le worker relit le message chez Resend (`GET /emails/receiving/{id}`, clé
`RESEND_API_KEY` du service) au moment de le lire, puis le traite exactement comme un message
de la boîte Gmail : rattachement, lecture, vérification, `mail_record`. L'authentification de
l'expéditeur est celle que Resend a constatée à la réception (DMARC) ; un message que Gmail a
fait suivre garde la signature DKIM de l'employeur, donc son DMARC.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime
from email.utils import parseaddr

import httpx

from mail import sync
from mail.message import Message
from mail.text import links_of, plain_text, without_quoted

API = "https://api.resend.com/emails/receiving"
KEY_ENV = "RESEND_API_KEY"
CHANNEL = "forward"
TIMEOUT_S = 20.0


def message_of(api: dict) -> Message:
    name, address = parseaddr(str(api.get("from") or ""))
    html = str(api.get("html") or "")
    text = str(api.get("text") or "") or plain_text(html)
    auth = api.get("authentication") if isinstance(api.get("authentication"), dict) else {}
    dmarc = str((auth or {}).get("dmarc") or "").lower()
    created = str(api.get("created_at") or "").replace("Z", "+00:00")
    try:
        received_at = datetime.fromisoformat(created)
    except ValueError:
        received_at = datetime.now(UTC)
    if received_at.tzinfo is None:
        received_at = received_at.replace(tzinfo=UTC)
    return Message(
        channel=CHANNEL,
        message_id=str(api.get("message_id") or "") or f"resend:{api.get('id', '')}",
        received_at=received_at.astimezone(UTC),
        sender=address.strip().lower(),
        display_name=name.strip(),
        subject=str(api.get("subject") or "").strip(),
        text=without_quoted(text),
        links=links_of(html, text),
        authenticated=True if dmarc == "pass" else False if dmarc == "fail" else None,
    )


def fetch(resend_id: str, *, http: httpx.Client, api_key: str) -> dict | None:
    """Le message chez Resend ; None s'il n'y est plus (effacé, expiré)."""
    r = http.get(f"{API}/{resend_id}", headers={"Authorization": f"Bearer {api_key}"})
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def run_user(
    sb,
    model,
    user_id: str,
    *,
    http: httpx.Client | None = None,
    api_key: str | None = None,
    limit: int = sync.LIMIT,
) -> sync.Report:
    """La file d'un compte : relire chez Resend, lire, enregistrer, vider ce qui est fait."""
    key = os.environ.get(KEY_ENV, "") if api_key is None else api_key
    report = sync.Report()
    if not key:
        report.error = "Lecture des messages reçus non configurée"
        return report
    http = http or httpx.Client(timeout=TIMEOUT_S)
    pending = (
        sb.rpc("mail_inbound_pending", {"p_user": user_id, "p_limit": limit}).execute().data or []
    )
    gone: list[str] = []
    messages: list[Message] = []
    by_message: dict[str, list[str]] = {}
    for row in pending:
        rid = str(row["resend_id"])
        api = fetch(rid, http=http, api_key=key)
        if api is None:
            gone.append(rid)
            continue
        m = message_of(api)
        messages.append(m)
        by_message.setdefault(m.key, []).append(rid)  # le même message suivi deux fois
    messages.sort(key=lambda m: m.received_at)
    cands = sync.candidates_of(sb, user_id)
    discover = bool(messages) and sync.discovery_on(sb, user_id)
    if messages and (cands or discover):
        sync.read_all(
            sb,
            model,
            user_id,
            cands,
            messages,
            report,
            channel=CHANNEL,
            limit=limit,
            discover=discover,
        )
    elif messages:
        report.skipped += len(messages)
        report.done += messages
    done = [*(rid for m in report.done for rid in by_message.pop(m.key, [])), *gone]
    if done:
        sb.rpc("mail_inbound_done", {"p_user": user_id, "p_ids": done}).execute()
    return sync.finish(sb, user_id, CHANNEL, report)
