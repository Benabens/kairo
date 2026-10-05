# Kairo — offre, quotas et paiement (décidé le 2026-09-27, prix revu le 2026-10-06)

## Offre
| Plan | Prix (TTC) | Scoring IA | Deadlines IA | Dossiers « Candidater » | Reste |
|---|---|---|---|---|---|
| Free | 0 € | 10 offres/jour | 5/jour | 3/mois | pipeline, relances, sources illimités |
| Pro | **15 €/mois** (lancement public, 06/10) | 100 offres/jour | 50/jour | 30/mois | idem |
| Owner (Ben) | abonnement Claude, 0 € API | illimité (limite = abonnement) | | | backend claude-cli, jamais sdk |

- Essai gratuit Pro : 7 jours, carte demandée au Checkout, un seul essai par compte.
- Pas d'offre annuelle au lancement (l'ancien 96 €/an est retiré ; à rouvrir si Ben fixe un montant).
- Plafond de sécurité : 4 $ de dépense API par utilisateur et par mois (tous plans). Au-delà : bascule en scoring par règles seul (sans IA) jusqu'au mois suivant, bandeau dans l'app. Jamais de facturation au-delà du prix.
- Positionnement : Huntr ~30-40 $/mois, Teal ~29 $/mois, Simplify Pro ~40 $/mois → Kairo nettement moins cher, cible étudiants.

## Coûts (hypothèses)
- Modèle externes : Claude Haiku 4.5 (1 $/M entrée, 5 $/M sortie), via Batch API (-50 %) + cache du prompt profil (-90 % sur la partie cachée), préfiltre par règles avant tout appel.
- ≈ 0,0015 $ par offre notée → Pro au plafond (3 000 offres/mois) ≈ 4,5 $ → d'où le cap à 4 $ ; usage réel attendu bien en dessous.
- Frais Stripe UE ≈ 1,5 % + 0,25 € par paiement.

## Stripe (sandbox « Environnement de test New business », partagé avec Cortex)
- Produit : `kairo_pro` (metadata : llm_scores_per_day=100, apply_dossiers_per_month=30, deadline_extractions_per_day=50, api_spend_cap_usd_per_month=4)
- Prix mensuel : lookup_key `kairo_pro_monthly`. La sandbox porte encore l'ancien prix à 1 200 cts
  (`price_1UK3iOK9Gza7lBE9pzzTBGld`) et l'annuel (`price_1UK3iUK9Gza7lBE9r3OsPszu`) tant que Ben n'a pas lancé
  `bash scripts/setup-stripe-live.sh --test --site …`, qui crée le prix à 1 500 cts et désactive les deux anciens.
- Live : rien n'existe encore ; tout est créé par `scripts/setup-stripe-live.sh` (`docs/BILLING.md`).

## Reste pour le passage en live (Ben)
- Activer le compte Stripe live (identité, IBAN) — Ben seul.
- Médiateur, SIRET, relecture juridique : `docs/LEGAL-TODO.md` (TVA : franchise en base, pas de Stripe Tax).
- Clés : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ANTHROPIC_API_KEY dans Vercel — Ben les colle lui-même.
