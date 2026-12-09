"""Compétences demandées (migration 242) : rattrapage des lectures d'offres.

Chaque offre du catalogue a sa lecture (`kairo_private.opportunity_skill` : mots du titre,
compétences citées), tenue à jour par un déclencheur quand son titre ou son texte change. Ce
script lit ce que le déclencheur n'a pas vu : les offres d'avant la 242 et toutes celles lues
avec un dictionnaire qui a changé depuis (`job_skill`). Tout se passe en base
(`opportunity_skill_refresh`, ~0,4 ms par offre) : aucune annonce ne quitte Supabase, rien ne
part vers une IA.

    uv run python skill_demand.py refresh     # le scan quotidien (cron.py), toléré

Sans la 242, la fonction n'existe pas : le script le dit et s'arrête sans erreur.
"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from db import _function_missing, get_client

# Un lot tient sous le délai des requêtes de PostgREST : en prod (09/12), ~10 ms par offre
# (200 offres ≈ 2 s ; 2 000 dépassaient le délai). 300 par lot ≈ 3 s ; 200 lots couvrent le
# catalogue entier (≈ 45 000 offres) le jour où le dictionnaire change.
BATCH = 300
MAX_BATCHES = 200


def refresh(client: Any, *, batch: int = BATCH, max_batches: int = MAX_BATCHES) -> int | None:
    """Lit les offres en attente par lots ; rend le nombre lu, ou None sans la 242."""
    done = 0
    for _ in range(max_batches):
        try:
            n = client.rpc("opportunity_skill_refresh", {"p_limit": batch}).execute().data
        except Exception as exc:
            if _function_missing(exc):
                return None
            raise
        done += int(n or 0)
        if int(n or 0) < batch:
            break
    return done


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("command", choices=["refresh"])
    parser.parse_args(argv)
    done = refresh(get_client())
    if done is None:
        print("compétences demandées : migration 242 pas encore appliquée, rien à lire")
    else:
        print(f"compétences demandées : {done} offre(s) lue(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
