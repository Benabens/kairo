"""Réponses sensibles du profil candidat : chiffrées HORS de la base (migration 050).

    v1.<nonce b64url>.<chiffré + étiquette b64url>      AES-256-GCM, nonce de 12 octets

La clé (`KAIRO_APPLY_PROFILE_KEY`, 32 octets en base64) ne vit que dans l'environnement du
serveur de l'app et de l'exécuteur : jamais en base, jamais dans le navigateur, jamais dans
un journal. La donnée associée est le `user_id` : un chiffré recopié sur la ligne d'un autre
compte ne se déchiffre pas. Miroir : app/src/lib/sealed.ts (même format, vecteur de test
commun).
"""

from __future__ import annotations

import base64
import json
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY_ENV = "KAIRO_APPLY_PROFILE_KEY"
VERSION = "v1"


class SealError(RuntimeError):
    """Clé absente ou mal formée, chiffré illisible. Le message ne cite jamais de contenu."""


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def load_key(raw: str | None = None, *, name: str = KEY_ENV) -> bytes:
    """La clé de 32 octets en base64 ; `name` : la variable d'environnement qui la porte (une clé
    par usage : réponses sensibles du profil, jetons Gmail — `mail/connect.py`)."""
    raw = (raw if raw is not None else os.environ.get(name) or "").strip()
    if not raw:
        raise SealError(f"{name} absente")
    try:
        key = base64.b64decode(raw + "=" * (-len(raw) % 4), altchars=b"-_", validate=True)
    except ValueError as exc:
        raise SealError(f"{name} n'est pas du base64") from exc
    if len(key) != 32:
        raise SealError(f"{name} doit faire 32 octets (openssl rand -base64 32)")
    return key


def seal(value: dict, user_id: str, key: bytes, *, nonce: bytes | None = None) -> str:
    nonce = nonce or os.urandom(12)
    plain = json.dumps(value, ensure_ascii=False, sort_keys=True).encode("utf-8")
    sealed = AESGCM(key).encrypt(nonce, plain, str(user_id).lower().encode("ascii"))
    return f"{VERSION}.{_b64(nonce)}.{_b64(sealed)}"


def unseal(sealed: str, user_id: str, key: bytes) -> dict:
    try:
        version, nonce, body = str(sealed).split(".")
        if version != VERSION:
            raise ValueError(version)
        plain = AESGCM(key).decrypt(_unb64(nonce), _unb64(body), str(user_id).lower().encode())
        value = json.loads(plain.decode("utf-8"))
    except (ValueError, InvalidTag):
        # Jamais le chiffré ni un fragment de clair dans l'erreur : elle finit dans un journal.
        raise SealError("réponses sensibles illisibles (clé changée ou ligne altérée)") from None
    if not isinstance(value, dict):
        raise SealError("réponses sensibles illisibles (forme inattendue)")
    return value
