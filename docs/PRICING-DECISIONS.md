# Kairo — offre, quotas, coût de l'IA par compte (06/10/2026)

Décision de Ben (06/10) : Kairo ouvert à tous, **Gratuit limité + Pro 15 €/mois**, essai 7 jours.
Les chiffres ci-dessous sont fixés par le chantier 2 du lancement public ; code : `scraper/scoring/plans.py`
(source), `app/src/lib/plans.ts` (miroir). Les metadata du produit Stripe priment quand elles existent.

## Offre
| Plan | Prix (TTC) | Offres notées par l'IA | Échéances + exigences lues par l'IA | Dossiers « Candidater » | Plafond de coût IA |
|---|---|---|---|---|---|
| Gratuit | 0 € | 10 / jour | 5 / jour | 3 / mois | 0,50 $ / mois |
| Pro | 15 € / mois | 150 / jour | 50 / jour | 30 / mois | 4 $ / mois |
| Propriétaire (Ben) | abonnement Claude, 0 € d'API | illimité | | | `claude-cli`, jamais `sdk` |

- Pipeline, relances, Réseau, sources, tri par règles : illimités sur les deux plans.
- Essai Pro : 7 jours, carte demandée au Checkout. Un essai poussé au maximum coûte environ 1 $.
- Plafond par compte atteint : tri par règles seul jusqu'au mois suivant, bandeau dans l'app. Jamais de
  facturation au-delà du prix.
- **Plafond global** `KAIRO_SPEND_CAP_USD` (tous comptes confondus, par mois ; 50 $ si la variable manque) :
  atteint → plus aucun appel payant pour personne, les jobs attendent et sont revérifiés toutes les 6 h.
  À poser par Ben là où tourne le worker `sdk`, **et** en limite de dépense dans la console Anthropic
  (seul garde-fou qui tient même si le code se trompe).
- Un seul essai par compte.
- Pro annuel : non décidé ; retiré du code et de l'offre au lancement (l'ancien 96 €/an correspondait à 12 €/mois).

## Coût mesuré (06/10/2026)
Modèle des comptes externes : Claude Haiku 4.5 — 1 $ par million de tokens en entrée, 5 $ en sortie ;
Message Batches : moitié prix. Mesure : vrais prompts sur 600 annonces récentes du catalogue, tokens de
**sortie comptés** par le modèle, tokens d'**entrée estimés** à partir de la taille des prompts
(3,3 caractères par token, + 300 tokens par appel pour le schéma de sortie). Aucun appel facturé n'a
encore eu lieu : à recaler sur `llm_usage` après la première semaine réelle.

| Opération | Lot | Entrée / lot | Sortie / lot (mesurée) | Coût par annonce, appel direct | En Message Batches |
|---|---|---|---|---|---|
| Notation | 20 | ≈ 3 000 | 1 590 – 2 004 | ≈ 0,0006 $ | ≈ 0,0003 $ |
| Échéance | 8 | ≈ 2 550 | 375 – 434 | ≈ 0,0006 $ | ≈ 0,0003 $ |
| Exigences | 5 | ≈ 3 000 | 1 600 – 1 810 | ≈ 0,0023 $ | ≈ 0,0012 $ |
| Dossier Candidater | 1 | — | — | ≈ 0,012 $ (**non mesuré**, ordre de grandeur) | — |

- La sortie fait les trois quarts du coût : une annonce notée produit ≈ 90 tokens (l'ancienne hypothèse
  était 60).
- **Pas de cache de prompt** : le prompt de notation fait ≈ 1 300 tokens, sous le minimum cacheable de
  Haiku 4.5 (4 096). L'ancienne hypothèse « −90 % grâce au cache » ne s'applique pas.
- Trois annonces sur quatre n'ont aucune date dans leur texte : elles sont classées sans appel.
- L'ancienne estimation (0,0015 $ par offre notée) était 5 fois trop haute en lot.

## Coût par compte et par mois
| | Gratuit, quotas au maximum | Pro, usage courant (un tiers des quotas) | Pro, quotas au maximum |
|---|---|---|---|
| Notation (lots) | 300 → 0,09 $ | 1 500 → 0,45 $ | 4 500 → 1,35 $ |
| Échéances + exigences (au tarif exigences) | 150 → 0,17 $ | 500 → 0,58 $ | 1 500 → 1,73 $ |
| Dossiers | 3 → 0,04 $ | 10 → 0,12 $ | 30 → 0,36 $ |
| **Total** | **≈ 0,30 $** | **≈ 1,15 $** | **≈ 3,45 $** |

- Recette d'un Pro : 15 € − frais Stripe (1,5 % + 0,25 € ≈ 0,48 €) = **14,5 €** (franchise de TVA).
  Même au maximum de tous ses quotas, un Pro laisse plus de 10 € ; le plafond de 4 $ borne le pire cas.
- Un compte gratuit coûte au plus 0,30 $ par mois (plafond dur 0,50 $) : un Pro finance environ
  45 comptes gratuits au maximum de leurs quotas.
- Le plafond global de 50 $ correspond à 14 Pro au maximum, ou 160 gratuits au maximum : à relever
  quand les abonnements arrivent.

## Nouveaux comptes : jamais tout le catalogue
Le catalogue compte 18 775 offres gardées et en reçoit ≈ 1 800 par semaine. Tout noter pour un compte
coûterait ≈ 11 $ en direct : exclu. Règle (`scraper/account_score.py`, `docs/LLM-WORKER.md`) :
1. les **règles du profil** du compte écartent et classent les offres visibles, gratuitement ;
2. à la fin de l'accueil, l'IA note en appel direct (résultat en une à deux minutes) les **40
   meilleures** (Gratuit) ou **300 meilleures** (Pro et essai) — 0,02 $ et 0,18 $, une seule fois ;
3. chaque jour, le quota du plan va aux offres les mieux classées pas encore notées, en lots ;
   un compte gratuit endormi depuis 30 jours n'est plus noté.

Échéances et exigences sont des faits de l'annonce, partagés (`docs/TENANCY.md`) : extraites une
fois pour tous, elles ne sont pas un coût par compte. Les lignes « échéances + exigences » du
tableau ci-dessus sont donc un **majorant** ; qui paie leur extraction pour le catalogue public
reste à décider.

## Positionnement
Huntr ≈ 30-40 $/mois, Teal ≈ 29 $/mois, Simplify Pro ≈ 40 $/mois : Kairo reste nettement moins cher, cible
étudiants.

## Stripe — produit à 15 € et quotas ci-dessus posés par `scripts/setup-stripe-live.sh` (chantier 4)
Metadata que le script pose sur le produit (lues dans `plans.ts`) : `llm_scores_per_day=150`, `deadline_extractions_per_day=50`, `apply_dossiers_per_month=30`, `api_spend_cap_usd_per_month=4`.

### Sandbox ( « Environnement de test New business », partagé avec Cortex)
- Produit : `kairo_pro` (metadata d'avant le script : llm_scores_per_day=100, apply_dossiers_per_month=30, deadline_extractions_per_day=50, api_spend_cap_usd_per_month=4)
- Prix mensuel : lookup_key `kairo_pro_monthly`. La sandbox porte encore l'ancien prix à 1 200 cts
  (`price_1UK3iOK9Gza7lBE9pzzTBGld`) et l'annuel (`price_1UK3iUK9Gza7lBE9r3OsPszu`) tant que Ben n'a pas lancé
  `bash scripts/setup-stripe-live.sh --test --site …`, qui crée le prix à 1 500 cts et désactive les deux anciens.
- Live : rien n'existe encore ; tout est créé par `scripts/setup-stripe-live.sh` (`docs/BILLING.md`).

## Reste pour le passage en live (Ben)
- Activer le compte Stripe live (identité, IBAN) — Ben seul.
- Médiateur, SIRET, relecture juridique : `docs/LEGAL-TODO.md` (TVA : franchise en base, pas de Stripe Tax).
- Clés : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ANTHROPIC_API_KEY dans Vercel — Ben les colle lui-même.
