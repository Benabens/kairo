"""Connecteurs « page carrière » : une plateforme de recrutement par module.

`CONNECTORS` les nomme par fournisseur (le `provider` d'une ligne du registre). Les quatre
plateformes historiques (Greenhouse, Lever, Ashby, SmartRecruiters) restent dans
`sources/ats.py`. Contrat d'un connecteur : `core.Connector`.
"""

from __future__ import annotations

from . import amazon, avature, eightfold, janestreet, jibe, oracle, talnet, workday
from .core import Connector

CONNECTORS: dict[str, Connector] = {
    module.PROVIDER: module
    for module in (eightfold, workday, oracle, janestreet, jibe, amazon, avature, talnet)
}

__all__ = ["CONNECTORS"]
