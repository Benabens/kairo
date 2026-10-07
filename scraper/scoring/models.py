"""Les modèles Claude que Kairo sait payer — source unique des prix et des limites.

Grille publique d'Anthropic lue le 08/10/2026 (relevé sourcé : docs/MODELS-RESEARCH.md).
Chaque identifiant est un instantané figé : un nouveau modèle = un nouvel identifiant, il
n'existe pas d'alias « dernier modèle ». D'où deux règles :

- un modèle ABSENT de cette table est refusé (`UnknownModel`) — jamais un prix par défaut,
  jamais un coût à zéro : un appel dont on ne connaît pas le prix n'entre ni dans les quotas
  ni dans le plafond de dépense ;
- la veille (`models_watch.py`, GitHub Action hebdomadaire) repère un modèle plus récent
  dans la ligne du modèle par défaut et ouvre une PR ou une issue — la bascule passe
  toujours par une PR qui change `DEFAULT_MODEL` ici.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass

# Modèle de la notation (propriétaire comme autres comptes), sauf `KAIRO_LLM_MODEL`.
DEFAULT_MODEL = "claude-haiku-5-5"

# Modèles dont les notes RESTENT valables quand un autre modèle prend le relais (décision de
# Ben, 08/10/2026) : changer de modèle ne périme pas une note. Seules les nouvelles offres et
# les vraies causes de péremption (profil modifié, barème changé) déclenchent une notation,
# faite alors par le modèle courant. La veille ajoute ici l'ancien défaut à chaque bascule.
NOTES_KEPT_FROM: tuple[str, ...] = ("claude-haiku-4-5",)
# Option explicite pour tout renoter après un changement de modèle (à poser le temps du run).
RENOTE_ENV = "KAIRO_RENOTE_ON_MODEL_CHANGE"

# Message Batches : moitié prix sur tous les tokens, cumulable avec le cache et les paliers.
BATCH_FACTOR = 0.5


def configured_model() -> str:
    """Le modèle en service : `KAIRO_LLM_MODEL` (VIGIE_LLM_MODEL, ancien nom, reste accepté),
    sinon `DEFAULT_MODEL`. Lu au moment de l'appel (après le chargement de `.env`)."""
    return os.environ.get("KAIRO_LLM_MODEL") or os.environ.get("VIGIE_LLM_MODEL") or DEFAULT_MODEL


def models_whose_notes_stand(model: str | None = None) -> tuple[str, ...]:
    """Les modèles dont une note est encore valable : `model` (le modèle en service, en
    premier), le défaut de la table et ceux de `NOTES_KEPT_FROM`. Avec
    `KAIRO_RENOTE_ON_MODEL_CHANGE=1` : le modèle en service seul — tout le reste est à refaire."""
    current = canonical(model or configured_model())
    if (os.environ.get(RENOTE_ENV) or "").strip() in ("1", "true", "yes"):
        return (current,)
    return tuple(dict.fromkeys([current, DEFAULT_MODEL, *NOTES_KEPT_FROM]))


class UnknownModel(LookupError):
    """Modèle sans prix connu : refusé, le job attend qu'on renseigne la table."""


@dataclass(frozen=True, slots=True)
class ModelSpec:
    """Prix en USD par million de tokens, limites en tokens."""

    line: str  # haiku | sonnet | opus | fable — la « ligne » de l'API Models
    input: float
    output: float
    cache_write: float  # écriture du cache (5 minutes)
    cache_read: float
    max_output_tokens: int
    cache_min_tokens: int  # sous ce seuil, un marqueur de cache est ignoré en silence
    # Palier « long prompt » : au-delà de ce nombre de tokens de prompt, TOUTE la requête
    # (entrée, cache, sortie) est facturée `long_prompt_factor` fois plus cher.
    long_prompt_over: int | None = None
    long_prompt_factor: float = 1.0
    # Le modèle réfléchit par défaut (réflexion comptée en tokens de sortie) ET accepte qu'on
    # la coupe : pour une notation on la coupe — coût prévisible, pas de sortie tronquée.
    # Faux pour les modèles sans réflexion par défaut, et pour ceux où elle ne se coupe pas
    # (Opus 5.5, Fable 5.1 : la demander coupée renvoie une erreur 400).
    disable_thinking: bool = False
    # Tokens comptés pour un même texte, rapportés au tokenizer de Haiku 4.5 (celui des
    # mesures de Kairo). Haiku 5.5 : « approximately 30% more tokens » (doc Anthropic).
    token_factor: float = 1.0


# Tokenizer : « Claude 4.7 and later […] produces approximately 30% more tokens for the same
# text » (grille publique). Les mesures de Kairo sont faites avec celui de Haiku 4.5.
NEW_TOKENIZER = 1.3


def _legacy(
    line: str,
    price_in: float,
    price_out: float,
    cache_min: int,
    max_out: int = 128_000,
    token_factor: float = NEW_TOKENIZER,
) -> ModelSpec:
    """Générations précédentes : écriture du cache à 125 %, lecture à 10 % de l'entrée."""
    return ModelSpec(
        line, price_in, price_out, price_in * 1.25, price_in * 0.1, max_out, cache_min,
        token_factor=token_factor,
    )  # fmt: skip


MODELS: dict[str, ModelSpec] = {
    # --- génération courante (grille et doc « Thinking » lues le 08/10/2026) ---------- #
    "claude-haiku-5-5": ModelSpec(
        "haiku", 0.10, 0.50, 0.125, 0.01, 128_000, 512,
        long_prompt_over=100_000, long_prompt_factor=5.0, disable_thinking=True,
        token_factor=NEW_TOKENIZER,
    ),
    # Sonnet 5.5, Opus 5.5, Fable 5.1 réfléchissent par défaut et REFUSENT `disabled` (400) :
    # avant d'en faire le modèle d'une notation, revoir les plafonds de sortie des scripts.
    "claude-sonnet-5-5": ModelSpec(
        "sonnet", 2.0, 10.0, 2.5, 0.10, 128_000, 512, token_factor=NEW_TOKENIZER
    ),
    "claude-opus-5-5": ModelSpec(
        "opus", 4.0, 20.0, 5.0, 0.20, 128_000, 512, token_factor=NEW_TOKENIZER
    ),
    "claude-fable-5-1": ModelSpec(
        "fable", 10.0, 50.0, 12.5, 0.25, 128_000, 512, token_factor=NEW_TOKENIZER
    ),
    # --- générations précédentes, encore servies ------------------------------------- #
    "claude-haiku-4-5": _legacy("haiku", 1.0, 5.0, 4096, 64_000, token_factor=1.0),
    "claude-sonnet-5": _legacy("sonnet", 2.0, 10.0, 1024),
    "claude-sonnet-4-6": _legacy("sonnet", 3.0, 15.0, 1024, token_factor=1.0),
    "claude-opus-5": _legacy("opus", 5.0, 25.0, 512),
    "claude-opus-4-8": _legacy("opus", 5.0, 25.0, 1024),
    "claude-opus-4-7": _legacy("opus", 5.0, 25.0, 2048),
    "claude-fable-5": _legacy("fable", 10.0, 50.0, 512),
}  # fmt: skip

# Un instantané daté (`claude-haiku-4-5-20251001`) est le même modèle que son alias.
_DATED = re.compile(r"-\d{8}$")


def canonical(model: str) -> str:
    return _DATED.sub("", (model or "").strip())


def is_known(model: str) -> bool:
    return canonical(model) in MODELS


def spec_for(model: str) -> ModelSpec:
    """Fiche du modèle — identifiant EXACT (ou son instantané daté), jamais un préfixe :
    `claude-haiku-6` n'hérite pas du prix de `claude-haiku-5-5`."""
    spec = MODELS.get(canonical(model))
    if spec is None:
        raise UnknownModel(
            f"modèle {model!r} sans prix connu — à renseigner dans scraper/scoring/models.py "
            "avant tout appel payant"
        )
    return spec


def cost_usd(
    model: str,
    *,
    input_tokens: int,
    output_tokens: int,
    cache_read_tokens: int = 0,
    cache_write_tokens: int = 0,
    batch: bool = False,
) -> float:
    """Coût d'un appel. `input_tokens` = entrée hors cache. Le palier « long prompt » se
    décide sur tout le prompt (entrée + cache lu + cache écrit) et vaut pour toute la requête —
    lecture prudente : la grille ne dit pas comment le seuil se compte."""
    spec = spec_for(model)
    prompt = input_tokens + cache_read_tokens + cache_write_tokens
    factor = (
        spec.long_prompt_factor
        if spec.long_prompt_over is not None and prompt > spec.long_prompt_over
        else 1.0
    )
    usd = (
        input_tokens * spec.input
        + cache_read_tokens * spec.cache_read
        + cache_write_tokens * spec.cache_write
        + output_tokens * spec.output
    ) / 1e6
    return usd * factor * (BATCH_FACTOR if batch else 1.0)


def newer_in_line(current: str, listed: list[dict]) -> dict | None:
    """Le modèle le plus récent de la même ligne que `current`, d'après la liste de l'API
    Models (`id`, `line`, `created_at`) ; None s'il n'y en a pas de plus récent. La ligne
    vient du champ `line` de l'API, jamais du nom. `current` absent de la liste : erreur —
    on ne conclut pas « rien de neuf » sur une comparaison impossible."""
    wanted = canonical(current)
    mine = next((m for m in listed if canonical(str(m.get("id") or "")) == wanted), None)
    if mine is None or not mine.get("line") or not _dated(mine):
        raise UnknownModel(
            f"modèle configuré {current!r} absent de la liste de l'API Models, ou sans ligne / "
            "sans date de sortie : comparaison impossible"
        )
    newer = [
        m
        for m in listed
        if m.get("line") == mine["line"]
        and canonical(str(m.get("id") or "")) != wanted  # un instantané daté du même modèle
        and _dated(m)
        and str(m["created_at"]) > str(mine["created_at"])
    ]
    return max(newer, key=lambda m: str(m["created_at"])) if newer else None


def _dated(listed_model: dict) -> bool:
    """Vraie date de sortie ? L'API rend une date « époque » (1970) quand elle l'ignore."""
    return str(listed_model.get("created_at") or "")[:4] >= "2020"
