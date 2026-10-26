"""Un message de recruteur le temps de sa lecture — en mémoire seulement.

Ce qui en part en base est décidé ailleurs (`record`) : domaine de l'expéditeur, objet, date,
citation. Le corps (`text`) et l'adresse de l'expéditeur ne quittent jamais ce processus, sauf
le texte vers le modèle qui le lit (borné, `read.MAX_TEXT`).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True, slots=True)
class Message:
    channel: str  # 'gmail' | 'forward'
    message_id: str  # en-tête Message-ID (sinon l'identifiant du fournisseur)
    received_at: datetime  # avec fuseau
    sender: str  # adresse de l'expéditeur
    display_name: str
    subject: str
    text: str  # corps en texte, sans la conversation citée
    links: tuple[str, ...]  # liens https du message
    # L'expéditeur est-il prouvé par le serveur qui a reçu le message (DMARC, DKIM aligné) ?
    # None : on ne sait pas.
    authenticated: bool | None
    # L'identifiant du message chez le fournisseur (Gmail), pour le lire en entier après le tri
    # sur ses en-têtes ; jamais en base.
    ref: str = ""

    @property
    def key(self) -> str:
        """Empreinte du message (dédoublonnage, `mail_message.message_key`)."""
        normalized = self.message_id.strip().strip("<>").strip().lower()
        return hashlib.sha256(normalized.encode("utf-8")).hexdigest()

    @property
    def sender_domain(self) -> str:
        return (
            self.sender.rsplit("@", 1)[-1].strip().strip(">").lower() if "@" in self.sender else ""
        )

    @property
    def sender_local(self) -> str:
        return (
            self.sender.rsplit("@", 1)[0].strip().strip("<").lower() if "@" in self.sender else ""
        )
