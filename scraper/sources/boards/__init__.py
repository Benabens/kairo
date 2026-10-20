"""Connecteurs « page carrière » : une plateforme de recrutement par module.

`CONNECTORS` les nomme par fournisseur (le `provider` d'une ligne du registre). Les quatre
plateformes historiques (Greenhouse, Lever, Ashby, SmartRecruiters) restent dans
`sources/ats.py`. Contrat d'un connecteur : `core.Connector`.
"""

from __future__ import annotations

import re

from . import (
    amazon,
    apple,
    avature,
    citadel,
    deshaw,
    eightfold,
    google,
    gresearch,
    janestreet,
    jibe,
    meta,
    oracle,
    socgen,
    talentsoft,
    talnet,
    workday,
)
from .core import Connector

CONNECTORS: dict[str, Connector] = {
    module.PROVIDER: module
    for module in (
        eightfold,
        workday,
        oracle,
        janestreet,
        jibe,
        amazon,
        avature,
        talnet,
        deshaw,
        gresearch,
        socgen,
        google,
        apple,
        talentsoft,
        citadel,
        meta,
    )
}

# Annonces des plateformes lues par `sources/ats.py` : leur identifiant dans l'adresse.
_GREENHOUSE_ID_RE = re.compile(r"[?&]gh_jid=(\d+)|greenhouse\.io/[\w-]+/jobs/(\d+)")
_UUID_BOARD_RE = re.compile(
    r"jobs\.(?:eu\.)?(?:lever\.co|ashbyhq\.com)/[\w.-]+/"
    r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})",
    re.IGNORECASE,
)


def posting_id_of(url: str | None, provider: str | None = None) -> str | None:
    """L'identifiant d'une annonce d'une page carrière, lu dans son adresse ; None pour une
    adresse qui n'en porte pas (reprise LinkedIn, page de liste, site inconnu).

    `provider` (le fournisseur d'une source `ats:<fournisseur>:…`) : SEUL son connecteur lit
    l'adresse — une adresse `/jobs/<nom>` ressemble à une annonce Jibe, elle n'en est une que
    sur un site Jibe. Sans fournisseur (une adresse collée, l'audit) : tous sont essayés.

    Sert à l'empreinte d'upsert des sources directes (`dedupe.offer_hash`) et à l'appariement
    de l'audit. Ce n'est pas la clé d'annonce du catalogue, qui n'est écrite qu'en SQL."""
    text = str(url or "")
    if not text:
        return None
    if provider in CONNECTORS:
        return CONNECTORS[provider].posting_id(text)
    match = _GREENHOUSE_ID_RE.search(text)
    if match:
        return match.group(1) or match.group(2)
    match = _UUID_BOARD_RE.search(text)
    if match:
        return match.group(1).lower()
    if provider is not None:  # Greenhouse, Lever, Ashby, SmartRecruiters : rien d'autre à lire
        return None
    for connector in CONNECTORS.values():
        found = connector.posting_id(text)
        if found:
            return found
    return None


__all__ = ["CONNECTORS", "posting_id_of"]
