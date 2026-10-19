# Kairo — offre, quotas, coût de l'IA par compte (06/10/2026)

> **19/10/2026 — plus de plan Gratuit** (décision de Ben, paywall) : une seule offre, **Pro à 9 € par mois ou
> 79 € par an**, sans essai. Sans abonnement en cours, un compte n'a accès à rien (paywall, `docs/BILLING.md`
> § Paywall) et aucun quota d'IA. Les lignes « Gratuit » ci-dessous sont l'historique d'avant cette décision.

Décision de Ben (06/10) : Kairo ouvert à tous, **Gratuit limité + Pro payant**. Le 09/10 : **pas d'essai
gratuit**, payant dès la souscription ; puis, sur l'audit des coûts (`docs/PRICING-COSTS.md`), **grille A :
Pro à 9 € par mois ou 79 € par an** (`app/src/lib/plans.ts`, lookup_keys `kairo_pro_monthly` et
`kairo_pro_yearly`). Les montants à 15 € plus bas dans ce document sont ceux d'avant cette décision.
Les chiffres ci-dessous sont fixés par le chantier 2 du lancement public ; code : `scraper/scoring/plans.py`
(source), `app/src/lib/plans.ts` (miroir). Les metadata du produit Stripe priment quand elles existent.

## Offre
| Plan | Prix (TTC) | Offres notées par l'IA | Échéances + exigences lues par l'IA | Dossiers « Candidater » | Plafond de coût IA |
|---|---|---|---|---|---|
| Gratuit | 0 € | 10 / jour | 5 / jour | 3 / mois | 0,50 $ / mois |
| Pro | 15 € / mois | 150 / jour | 50 / jour | 30 / mois | 4 $ / mois |
| Propriétaire (Ben) | abonnement Claude, 0 € d'API | illimité | | | `claude-cli`, jamais `sdk` |

- Pipeline, relances, Réseau, sources, tri par règles : illimités sur les deux plans.
- ~~Essai Pro de 7 jours~~ : retiré le 09/10 (décision de Ben). Le plan Gratuit sert d'essai.
- Plafond par compte atteint : tri par règles seul jusqu'au mois suivant, bandeau dans l'app. Jamais de
  facturation au-delà du prix.
- **Plafond global** `KAIRO_SPEND_CAP_USD` (tous comptes confondus, par mois ; 50 $ si la variable manque) :
  atteint → plus aucun appel payant pour personne, les jobs attendent et sont revérifiés toutes les 6 h.
  À poser par Ben là où tourne le worker `sdk`, **et** en limite de dépense dans la console Anthropic
  (seul garde-fou qui tient même si le code se trompe).
- Pro annuel : non décidé ; retiré du code et de l'offre au lancement (l'ancien 96 €/an correspondait à 12 €/mois).

## Coût par annonce (recalculé le 08/10/2026 pour Claude Haiku 5.5)
Modèle de la notation : **Claude Haiku 5.5** (`claude-haiku-5-5`, sorti le 07/10/2026) — 0,10 $ par
million de tokens en entrée, 0,50 $ en sortie, Message Batches à moitié prix. Table des prix et des
limites : `scraper/scoring/models.py` ; relevé sourcé : `docs/MODELS-RESEARCH.md` ; suivi des nouveaux
modèles : `docs/MODELS.md`.

Ce qui est **mesuré** : les tokens par opération, le 06/10 sur de vrais prompts (600 annonces récentes),
avec Haiku 4.5 — sortie comptée par le modèle, entrée estimée d'après la taille des prompts.
Ce qui est **calculé** : le coût sur Haiku 5.5 = ces tokens × 1,3 (son tokenizer compte environ 30 % de
tokens en plus pour le même texte, d'après Anthropic) × sa grille, réflexion coupée. Aucun appel facturé
n'a encore eu lieu : à recaler sur `llm_usage` après la première semaine réelle.

| Opération | Tokens par annonce mesurés (entrée / sortie) | Haiku 4.5, direct | Haiku 5.5, direct | Haiku 5.5, Message Batches |
|---|---|---|---|---|
| Notation | 150 / 90 | 0,0006 $ | ≈ 0,00008 $ | ≈ 0,00004 $ |
| Échéance | 320 / 50 | 0,0006 $ | ≈ 0,00007 $ | ≈ 0,00004 $ |
| Exigences | 600 / 340 | 0,0023 $ | ≈ 0,0003 $ | ≈ 0,00015 $ |
| Dossier Candidater (**non mesuré**) | 4 000 / 1 600 | 0,012 $ | ≈ 0,0016 $ | — |

- Le gain réel est d'environ **7,7 fois**, pas 10 : le prix par token est divisé par dix, mais le même
  texte fait ≈ 30 % de tokens en plus.
- La sortie fait les trois quarts du coût. Haiku 5.5 réfléchit par défaut et la réflexion se paie en
  tokens de sortie : le code la coupe pour la notation (`thinking: disabled`).
- Le cache de prompt devient possible (minimum 512 tokens, contre 4 096) ; il n'est pas compté ici — il
  porterait sur la moitié de l'entrée, soit un dixième du coût.
- Au-delà de 100 000 tokens de prompt, Haiku 5.5 coûte cinq fois plus cher sur toute la requête. Les
  prompts de Kairo font ≈ 4 000 tokens : le palier est codé, jamais atteint.
- Trois annonces sur quatre n'ont aucune date dans leur texte : elles sont classées sans appel.

## Coût par compte et par mois (quotas inchangés)
| | Gratuit, quotas au maximum | Pro, usage courant (un tiers des quotas) | Pro, quotas au maximum |
|---|---|---|---|
| Notation (lots) | 300 → 0,012 $ | 1 500 → 0,06 $ | 4 500 → 0,18 $ |
| Échéances + exigences (au tarif exigences) | 150 → 0,023 $ | 500 → 0,08 $ | 1 500 → 0,23 $ |
| Dossiers | 3 → 0,005 $ | 10 → 0,016 $ | 30 → 0,05 $ |
| **Total, Haiku 5.5** | **≈ 0,04 $** | **≈ 0,15 $** | **≈ 0,45 $** |
| Rappel, Haiku 4.5 | ≈ 0,30 $ | ≈ 1,15 $ | ≈ 3,45 $ |

- Recette d'un Pro : 15 € − frais Stripe (1,5 % + 0,25 € ≈ 0,48 €) = **14,5 €** (franchise de TVA).
  Un Pro au maximum de tous ses quotas coûte moins de 0,50 $.
- Un Pro finance environ 350 comptes gratuits au maximum de leurs quotas (c'était 45).
- Le plafond global de 50 $ couvre environ 110 Pro au maximum, ou 1 200 gratuits au maximum.
- Les plafonds par compte (0,50 $ et 4 $) et les quotas n'ont **pas** été changés : ils sont maintenant
  très au-dessus du coût réel. Ce que le nouveau prix permet est une décision de Ben (proposition dans
  la PR du 08/10).

## Nouveaux comptes : jamais tout le catalogue
Le catalogue compte 18 775 offres gardées et en reçoit ≈ 1 800 par semaine. Tout noter pour un compte
coûterait ≈ 1,50 $ en direct avec Haiku 5.5 (≈ 11 $ avec Haiku 4.5). Règle (`scraper/account_score.py`, `docs/LLM-WORKER.md`) :
1. les **règles du profil** du compte écartent et classent les offres visibles, gratuitement ;
2. à la fin de l'accueil, l'IA note en appel direct (résultat en une à deux minutes) les **40
   meilleures** (Gratuit) ou **300 meilleures** (Pro et essai) — 0,003 $ et 0,023 $, une seule fois ;
3. chaque jour, le quota du plan va aux offres les mieux classées pas encore notées, en lots ;
   un compte gratuit endormi depuis 30 jours n'est plus noté.

**Offre affichée (09/10)** : les CGV et Réglages → Abonnement ne citent plus que deux quotas — offres
notées par jour, dossiers par mois. Le quota « échéances par jour » (5 / 50) reste dans les constantes et
les metadata Stripe mais n'est plus vendu : aucun compte ne déclenche une lecture d'échéance.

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
