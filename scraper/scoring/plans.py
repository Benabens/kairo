"""Offre et quotas — docs/PRICING-DECISIONS.md (27/09/2026). Source unique côté Python ;
miroir app/src/lib/plans.ts. Les metadata du produit Stripe `kairo_pro` (reçues par webhook
dans subscription.limits) priment sur ces constantes quand elles existent.

Le propriétaire (routing.is_owner) n'est jamais soumis aux quotas : abonnement Claude,
backend claude-cli, jamais sdk.
"""

from __future__ import annotations

FREE = "free"
PRO = "pro"

# Par plan : offres notées / jour, extractions de deadlines / jour, dossiers Candidater / mois.
LIMITS: dict[str, dict[str, int]] = {
    FREE: {
        "llm_scores_per_day": 10,
        "deadline_extractions_per_day": 5,
        "apply_dossiers_per_month": 3,
    },
    PRO: {
        "llm_scores_per_day": 100,
        "deadline_extractions_per_day": 50,
        "apply_dossiers_per_month": 30,
    },
}
# Plafond de sécurité : dépense API par utilisateur et par mois, tous plans. Au-delà :
# règles seules (sans IA) jusqu'au mois suivant, bandeau dans l'app.
API_SPEND_CAP_USD_PER_MONTH = 4.0
# Coût estimé par offre notée (Haiku 4.5, Batch API, cache du prompt profil).
EST_USD_PER_OFFER = 0.0015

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


def spend_cap_usd(overrides: dict | None = None) -> float:
    try:
        return float(
            (overrides or {}).get("api_spend_cap_usd_per_month", API_SPEND_CAP_USD_PER_MONTH)
        )
    except (TypeError, ValueError):
        return API_SPEND_CAP_USD_PER_MONTH
