"""Offre et quotas — docs/PRICING-DECISIONS.md (09/10/2026 : Pro 9 €/mois ou 79 €/an). Source unique
côté Python ; miroir app/src/lib/plans.ts. Les metadata du produit Stripe `kairo_pro` (reçues
par webhook dans subscription.limits) priment sur ces constantes quand elles existent.

Une seule offre : Pro (décision de Ben du 19/10/2026, paywall — plus de plan gratuit). Un
compte sans abonnement en cours n'a aucun quota : aucun appel payant (`routing.NoSubscription`).
Le propriétaire (routing.is_owner) n'est jamais soumis aux quotas : abonnement Claude,
backend claude-cli, jamais sdk.
"""

from __future__ import annotations

import os

from . import models

PRO = "pro"

# Offres notées / jour, extractions (échéances, exigences) / jour, dossiers Candidater / mois,
# notes de la Capture lues par le worker / mois, bilans collés dans la page Échéances / mois,
# messages de recruteurs lus à l'adresse de suivi / mois, fiches de « Mon CV » proposées par le
# modèle / mois (une passe du Jury d'une offre y compte pour 1), brouillons « Écrire à un labo »
# / mois (211, 26/10/2026 : défaut à confirmer par Ben, hors offre affichée ; un brouillon
# ≈ 0,002 $ : 60 ≈ 0,12 $ ; la base en borne 8 par jour), réponses de référence des exercices
# d'entretien / mois (249, 14/12/2026 : défaut à confirmer par Ben, hors offre affichée).
# Les quatre derniers quotas (Capture, 13/10/2026, migration 115 ; bilans, 20/10/2026, migration
# 161 ; adresse de suivi, 20/10/2026, migration 156 ; Mon CV, 20/10/2026, migration 165) sont des
# DÉFAUTS à confirmer par Ben : ils ne sont ni dans l'offre affichée ni dans les metadata Stripe,
# donc pas dans le miroir `plans.ts`. Au pire, 300 lectures de la Capture coûtent 0,37 $ par mois ;
# voir `estimate_usd` pour les bilans et les messages ; une fiche ≈ 0,003 $ : 200 fiches ≈ 0,6 $.
LIMITS: dict[str, dict[str, int]] = {
    PRO: {
        "llm_scores_per_day": 150,
        "deadline_extractions_per_day": 50,
        "apply_dossiers_per_month": 30,
        "capture_extractions_per_month": 300,
        "agenda_extractions_per_month": 300,
        "mail_reads_per_month": 600,
        "cv_sheets_per_month": 200,
        # Tours de la Discussion d'une Ligne (02/11, migration 198) : un message, un tour
        # (≈ 0,003 $ au majorant). Défaut à confirmer par Ben, hors offre affichée ; 100 tours
        # ≈ 20 lignes travaillées. 150 ferait passer un Pro au maximum de tout au-dessus de 4 $.
        "cv_chat_turns_per_month": 100,
        "lab_drafts_per_month": 60,
        "interview_references_per_month": 40,
    },
}
# Première notation d'un compte (une seule fois, hors quota du jour) : la tête du classement
# des règles de son profil, en appel direct pour répondre dans la minute.
ONBOARDING_SCORES: dict[str, int] = {PRO: 300}
ONBOARDING_KIND = "onboarding"
# Éligibilité d'un compte public (docs/RANKING.md § 8) : les exigences ne sont lues que pour
# la tête de SON classement, dans le reste de son quota du jour d'extractions. Réglable sur le
# service par `KAIRO_ELIGIBILITY_TOP` ; 0 coupe toute la chaîne (plus aucun appel de ce type).
ELIGIBILITY_TOP = 50
ELIGIBILITY_TOP_ENV = "KAIRO_ELIGIBILITY_TOP"
# Capture du Réseau lue par le worker pour les comptes publics (job `capture_extract`) :
# ouverte par défaut ; `KAIRO_CAPTURE_PUBLIC=0` sur le service la coupe (plus aucun appel de ce
# type, l'écran dit de compléter la fiche à la main). Le propriétaire n'est pas concerné.
CAPTURE_PUBLIC_ENV = "KAIRO_CAPTURE_PUBLIC"
# Bilans des Échéances lus pour les comptes publics (job `agenda_extract`) : ouverts par défaut ;
# `KAIRO_AGENDA_PUBLIC=0` sur le service les coupe (l'écran dit « lecture fermée »).
AGENDA_PUBLIC_ENV = "KAIRO_AGENDA_PUBLIC"
# « Mon CV » (job `cv_sheet`) pour les comptes publics : ouvert par défaut ; `KAIRO_CV_PUBLIC=0`
# sur le service le coupe (les lignes demandées le disent, la personne écrit sa fiche seule).
CV_PUBLIC_ENV = "KAIRO_CV_PUBLIC"
# « Écrire à un labo » (job `lab_contact`, 211) pour les comptes publics : FERMÉ par défaut —
# réservé au propriétaire au départ (décision de Ben du 27/10, défaut modifiable) ;
# `KAIRO_LAB_PUBLIC=1` sur le service l'ouvre (miroir `NEXT_PUBLIC_KAIRO_LAB_PUBLIC` pour l'écran).
# Fermé, un brouillon le dit (« closed ») ; les publications (OpenAlex, sans IA) se lisent toujours.
LAB_PUBLIC_ENV = "KAIRO_LAB_PUBLIC"
# Réponses de référence des entretiens (job `interview_reference`, 249) pour les comptes abonnés :
# ouvertes par défaut ; `KAIRO_REFERENCE_PUBLIC=0` sur le service les coupe (l'exercice le dit).
REFERENCE_PUBLIC_ENV = "KAIRO_REFERENCE_PUBLIC"

# Plafond de sécurité : dépense API par utilisateur et par mois. Au-delà : règles seules
# (sans IA) jusqu'au mois suivant, bandeau dans l'app. Un Pro au maximum de tous ses quotas
# reste sous 4 $.
SPEND_CAP_USD_PER_MONTH: dict[str, float] = {PRO: 4.0}
API_SPEND_CAP_USD_PER_MONTH = SPEND_CAP_USD_PER_MONTH[PRO]

# Plafond GLOBAL (tous comptes facturés confondus, par mois) : `KAIRO_SPEND_CAP_USD`.
# Atteint → plus aucun appel payant pour personne, les jobs attendent.
GLOBAL_SPEND_CAP_ENV = "KAIRO_SPEND_CAP_USD"
DEFAULT_GLOBAL_SPEND_CAP_USD = 50.0

# Tokens par élément (entrée, sortie), mesurés le 06/10/2026 sur de vraies offres avec le
# tokenizer de Haiku 4.5 (docs/PRICING-DECISIONS.md) ; `apply_plan` : ordre de grandeur, non
# mesuré. L'estimation d'avant appel = ces tokens × le prix du modèle configuré
# (`scoring/models.py`). Elle sert à refuser un job AVANT l'appel ; la dépense réelle vient
# de `llm_usage`.
TOKENS_PER_ITEM: dict[str, tuple[int, int]] = {
    "score": (150, 90),
    "rescore": (150, 90),
    "deadlines": (320, 50),
    "requirements": (600, 340),
    "apply_plan": (4000, 1600),
    # Une note de la Capture : règles + schéma (≈ 1 800 tokens), jusqu'à 150 contacts connus,
    # la note (6 000 caractères au plus) ; sortie bornée à 2 000. Majorant, non mesuré.
    "capture_extract": (6000, 700),
    # Un bilan : règles + schéma (≈ 1 500 tokens), le bilan (8 000 caractères au plus) ; sortie
    # bornée à 4 000 (≈ 40 éléments). Majorant, non mesuré.
    "agenda_extract": (4000, 2500),
    # Un message de recruteur lu par le worker (adresse de suivi, migration 156) : consignes
    # (≈ 900 tokens) + le message borné à 6 000 caractères ; sortie bornée à 600. Majorant.
    "mail_classify": (2600, 160),
    # Un message de la boîte Gmail connectée (migration 177) : le même contrat, avec l'employeur
    # et l'intitulé quand il faut trouver la candidature (176). Majorant.
    "mail_gmail": (2700, 200),
    # Une fiche de « Mon CV » : règles + forme attendue (≈ 1 500 tokens), le CV étiqueté (un CV
    # de deux pages ≈ 3 000 tokens, borné à 24 000 caractères), les notes de la ligne ; sortie
    # bornée à 3 500. Majorant, non mesuré.
    "cv_sheet": (8000, 2500),
    # Une passe du Jury de « Mon CV » : trois Juges (consignes ≈ 1 200 tokens, l'offre bornée à
    # 8 000 caractères, le CV étiqueté, les notes et le profil ≈ 8 000 tokens chacun ; sortie
    # bornée à 2 500, ≈ 1 500 en pratique) et jusqu'à deux Demandes en plus (≈ 4 500 / 1 000).
    # Majorant, non mesuré.
    # + le chef du jury (02/11) : les objections fusionnées et l'offre (≈ 5 000 / 600).
    "cv_jury": (38000, 7100),
    # Un tour de la Discussion d'une Ligne (02/11, migration 198) : consignes (≈ 1 500 tokens),
    # la ligne et son entrée, les messages récents bornés à 30 000 caractères au total
    # (`cv_chat.MAX_PROMPT_CHARS`, ≈ 8 500 tokens), la fiche du tour précédent (60 éléments au
    # plus) et ce qui a été retiré, le profil ; sortie bornée à 3 000, ≈ 1 500 mesurés (essai réel
    # du 03/11). Majorant.
    "cv_chat": (14000, 2000),
    # Un brouillon « Écrire à un labo » : règles (≈ 500 tokens), trois résumés bornés à 1 200
    # caractères, les faits bornés à 1 800 ; sortie ≈ 180 mots + 300 caractères. Majorant.
    "lab_contact": (3000, 800),
    # Une réponse de référence (249) : règles (≈ 700 tokens), la question bornée à 10 000
    # caractères et son code de départ à 4 000 ; sortie bornée à 2 500, ≈ 350 à l'oral et
    # ≈ 900 pour du code. Majorant.
    "interview_reference": (3500, 1000),
}

# kind de llm_job → (quota, période)
QUOTA_BY_KIND: dict[str, tuple[str, str]] = {
    "score": ("llm_scores_per_day", "day"),
    "rescore": ("llm_scores_per_day", "day"),
    "deadlines": ("deadline_extractions_per_day", "day"),
    "requirements": ("deadline_extractions_per_day", "day"),
    "apply_plan": ("apply_dossiers_per_month", "month"),
    "capture_extract": ("capture_extractions_per_month", "month"),
    "agenda_extract": ("agenda_extractions_per_month", "month"),
    "mail_classify": ("mail_reads_per_month", "month"),
    "mail_gmail": ("mail_reads_per_month", "month"),
    "cv_sheet": ("cv_sheets_per_month", "month"),
    # Le Jury d'une offre compte dans le même quota que les fiches (décision de Ben, 21/10 :
    # une passe = 1 ; la Demande en plus ne compte pas de nouvelle passe).
    "cv_jury": ("cv_sheets_per_month", "month"),
    "cv_chat": ("cv_chat_turns_per_month", "month"),
    "lab_contact": ("lab_drafts_per_month", "month"),
    "interview_reference": ("interview_references_per_month", "month"),
}


def limits_for(plan: str | None, overrides: dict | None = None) -> dict[str, int]:
    """Limites effectives : constantes du plan, puis metadata Stripe (entiers seulement).
    Sans abonnement (plan None ou inconnu) : zéro partout."""
    if plan not in LIMITS:
        return dict.fromkeys(LIMITS[PRO], 0)
    base = dict(LIMITS[plan])
    for key, val in (overrides or {}).items():
        if key in base:
            try:
                base[key] = int(val)
            except (TypeError, ValueError):
                continue
    return base


def spend_cap_usd(plan: str | None = None, overrides: dict | None = None) -> float:
    """Plafond mensuel du plan, metadata Stripe prioritaires. Sans abonnement : 0 $."""
    if plan not in SPEND_CAP_USD_PER_MONTH:
        return 0.0
    base = SPEND_CAP_USD_PER_MONTH[plan]
    try:
        return float((overrides or {}).get("api_spend_cap_usd_per_month", base))
    except (TypeError, ValueError):
        return base


def estimate_usd(kind: str, items: int, *, batch: bool = False, model: str | None = None) -> float:
    """Coût attendu d'un job : `items` éléments (au moins un) de ce `kind`, au prix de
    `model` (défaut : le modèle configuré). Modèle sans prix connu : `UnknownModel`."""
    model = model or models.configured_model()
    tokens_in, tokens_out = TOKENS_PER_ITEM.get(kind, TOKENS_PER_ITEM["score"])
    factor = models.spec_for(model).token_factor
    # Prix d'UN élément, puis × le nombre : les éléments partent par petits lots, jamais dans
    # une seule requête — additionner les tokens déclencherait à tort le palier « long prompt ».
    per_item = models.cost_usd(
        model, input_tokens=tokens_in * factor, output_tokens=tokens_out * factor, batch=batch
    )
    return max(1, int(items)) * per_item


def eligibility_top(env: dict[str, str] | os._Environ | None = None) -> int:
    """`KAIRO_ELIGIBILITY_TOP` : taille de la tête du classement dont le worker lit les
    exigences pour un compte public. Absent ou illisible = 50 ; 0 = chaîne coupée."""
    raw = ((env if env is not None else os.environ).get(ELIGIBILITY_TOP_ENV) or "").strip()
    try:
        value = int(raw)
    except ValueError:
        return ELIGIBILITY_TOP
    return value if value >= 0 else ELIGIBILITY_TOP


def _switch_open(name: str, env: dict[str, str] | os._Environ | None) -> bool:
    """Un interrupteur du service : faux seulement s'il dit explicitement « 0 » (ou false / off /
    no). Absent ou autre : ouvert."""
    raw = ((env if env is not None else os.environ).get(name) or "").strip().lower()
    return raw not in ("0", "false", "off", "no")


def capture_public_open(env: dict[str, str] | os._Environ | None = None) -> bool:
    """`KAIRO_CAPTURE_PUBLIC` : la Capture des comptes publics est-elle lue par le worker ?"""
    return _switch_open(CAPTURE_PUBLIC_ENV, env)


def agenda_public_open(env: dict[str, str] | os._Environ | None = None) -> bool:
    """`KAIRO_AGENDA_PUBLIC` : les bilans des comptes publics sont-ils lus par le worker ?"""
    return _switch_open(AGENDA_PUBLIC_ENV, env)


def cv_public_open(env: dict[str, str] | os._Environ | None = None) -> bool:
    """`KAIRO_CV_PUBLIC` : les fiches de « Mon CV » des comptes publics sont-elles proposées par
    le worker ?"""
    return _switch_open(CV_PUBLIC_ENV, env)


def reference_public_open(env: dict[str, str] | os._Environ | None = None) -> bool:
    """`KAIRO_REFERENCE_PUBLIC` : les réponses de référence des comptes abonnés sont-elles
    écrites par le worker ?"""
    return _switch_open(REFERENCE_PUBLIC_ENV, env)


def lab_public_open(env: dict[str, str] | os._Environ | None = None) -> bool:
    """`KAIRO_LAB_PUBLIC` : les brouillons « Écrire à un labo » des comptes publics sont-ils
    écrits par le worker ? Fermé sauf « 1 » explicite — la même lecture que l'écran
    (`draftsOpen`, `NEXT_PUBLIC_KAIRO_LAB_PUBLIC`) : jamais ouvert d'un côté et fermé de l'autre."""
    return ((env if env is not None else os.environ).get(LAB_PUBLIC_ENV) or "").strip() == "1"


def global_spend_cap_usd(env: dict[str, str] | os._Environ | None = None) -> float:
    """`KAIRO_SPEND_CAP_USD` ; absent ou illisible = 50 $ (jamais « sans plafond ») ;
    0 = aucun appel payant."""
    raw = ((env if env is not None else os.environ).get(GLOBAL_SPEND_CAP_ENV) or "").strip()
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_GLOBAL_SPEND_CAP_USD
    return value if value >= 0 else DEFAULT_GLOBAL_SPEND_CAP_USD
