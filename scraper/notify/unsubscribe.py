"""Le lien « Ne plus recevoir » du résumé du jour : jeton `v1.<compte>.<AAAAMMJJ>.<signature>`,
HMAC-SHA256 de `alert-unsubscribe:v1:<compte>:<jour>` par KAIRO_UNSUB_SECRET, base64url, 32
caractères. L'app le vérifie (`app/src/lib/unsubscribe.ts`, même vecteur de test) et n'en fait
qu'une chose : éteindre l'e-mail de ce compte (migration 225)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
from datetime import datetime


def secret() -> str:
    return (os.environ.get("KAIRO_UNSUB_SECRET") or "").strip()


def token(key: str, user_id: str, issued: datetime) -> str:
    day = issued.strftime("%Y%m%d")
    mac = hmac.new(key.encode(), f"alert-unsubscribe:v1:{user_id}:{day}".encode(), hashlib.sha256)
    sig = base64.urlsafe_b64encode(mac.digest()).decode().rstrip("=")[:32]
    return f"v1.{user_id}.{day}.{sig}"


def links(app_url: str, user_id: str | None, issued: datetime) -> tuple[str, dict[str, str]]:
    """(lien du pied, en-têtes de l'e-mail). Sans secret ou sans compte : le pied renvoie à
    Réglages et aucun en-tête ne part (un lien qui ne marcherait pas vaut moins que pas de lien)."""
    key = secret()
    if not (key and user_id):
        return f"{app_url}/reglages#email-du-jour", {}
    t = token(key, user_id, issued)
    return f"{app_url}/desinscription?t={t}", {
        "List-Unsubscribe": f"<{app_url}/api/alerts/unsubscribe?t={t}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
