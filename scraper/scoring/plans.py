"""Offre et quotas — docs/PRICING-DECISIONS.md (06/10/2026 : Pro 15 €/mois). Source unique
côté Python ; miroir app/src/lib/plans.ts. Les metadata du produit Stripe `kairo_pro` (reçues
par webhook dans subscription.limits) priment sur ces constantes quand elles existent.

Le propriétaire (routing.is_owner) n'est jamais soumis aux quotas : abonnement Claude,
backend claude-cli, jamais sdk.
"""

from __future__ import annotations

import os

FREE = "free"
PRO = "pro"

# Par plan : offres notées / jour, extractions (échéances, exigences) / jour, dossiers
# Candidater / mois.
LIMITS: dict[str, dict[str, int]] = {
    FREE: {
        "llm_scores_per_day": 10,
        "deadline_extractions_per_day": 5,
        "apply_dossiers_per_month": 3,
    },
    PRO: {
        "llm_scores_per_day": 150,
        "deadline_extractions_per_day": 50,
        "apply_dossiers_per_month": 30,
    },
}
# Première notation d'un compte (une seule fois, hors quota du jour) : la tête du classement
# des règles de son profil, en appel direct pour répondre dans la minute.
ONBOARDING_SCORES: dict[str, int] = {FREE: 40, PRO: 300}
ONBOARDING_KIND = "onboarding"

# Plafond de sécurité : dépense API par utilisateur et par mois. Au-delà : règles seules
# (sans IA) jusqu'au mois suivant, bandeau dans l'app. Un compte gratuit ne peut jamais
# coûter plus de 0,50 $ ; un Pro au maximum de tous ses quotas reste sous 4 $.
SPEND_CAP_USD_PER_MONTH: dict[str, float] = {FREE: 0.5, PRO: 4.0}
API_SPEND_CAP_USD_PER_MONTH = SPEND_CAP_USD_PER_MONTH[PRO]

# Plafond GLOBAL (tous comptes facturés confondus, par mois) : `KAIRO_SPEND_CAP_USD`.
# Atteint → plus aucun appel payant pour personne, les jobs attendent.
GLOBAL_SPEND_CAP_ENV = "KAIRO_SPEND_CAP_USD"
DEFAULT_GLOBAL_SPEND_CAP_USD = 50.0

# Coût estimé par élément, en appel DIRECT (Haiku 4.5, 1 $ / 5 $ par million de tokens) —
# mesuré le 06/10/2026 sur de vraies offres (docs/PRICING-DECISIONS.md). Message Batches :
# moitié prix. Sert à refuser un job AVANT l'appel ; la dépense réelle vient de `llm_usage`.
EST_USD_PER_ITEM: dict[str, float] = {
    "score": 0.0006,
    "rescore": 0.0006,
    "deadlines": 0.0006,
    "requirements": 0.0023,
    "apply_plan": 0.012,
}
BATCH_FACTOR = 0.5
EST_USD_PER_OFFER = EST_USD_PER_ITEM["score"]

# kind de llm_job → (quota, période)
QUOTA_BY_KIND: dict[str, tuple[str, str]] = {
    "score": ("llm_scores_per_day", "day"),
    "rescore": ("llm_scores_per_day", "day"),
    "deadlines": ("deadline_extractions_per_day", "day"),
    "requirements": ("deadline_extractions_per_day", "day"),
    "apply_plan": ("apply_dossiers_per_month", "month"),
}


def limits_for(plan: str, overrides: dict | None = None) -> dict[str, int]:
    """Limites effectives : constantes du plan, puis metadata Stripe (entiers seulement)."""
    base = dict(LIMITS.get(plan or FREE, LIMITS[FREE]))
    for key, val in (overrides or {}).items():
        if key in base:
            try:
                base[key] = int(val)
            except (TypeError, ValueError):
                continue
    return base


def spend_cap_usd(plan: str | None = None, overrides: dict | None = None) -> float:
    """Plafond mensuel du plan (plan inconnu = gratuit), metadata Stripe prioritaires."""
    base = SPEND_CAP_USD_PER_MONTH.get(plan or FREE, SPEND_CAP_USD_PER_MONTH[FREE])
    try:
        return float((overrides or {}).get("api_spend_cap_usd_per_month", base))
    except (TypeError, ValueError):
        return base


def estimate_usd(kind: str, items: int, *, batch: bool = False) -> float:
    """Coût attendu d'un job : `items` éléments (au moins un) de ce `kind`."""
    per_item = EST_USD_PER_ITEM.get(kind, EST_USD_PER_OFFER)
    return max(1, int(items)) * per_item * (BATCH_FACTOR if batch else 1.0)


def global_spend_cap_usd(env: dict[str, str] | os._Environ | None = None) -> float:
    """`KAIRO_SPEND_CAP_USD` ; absent ou illisible = 50 $ (jamais « sans plafond ») ;
    0 = aucun appel payant."""
    raw = ((env if env is not None else os.environ).get(GLOBAL_SPEND_CAP_ENV) or "").strip()
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_GLOBAL_SPEND_CAP_USD
    return value if value >= 0 else DEFAULT_GLOBAL_SPEND_CAP_USD
