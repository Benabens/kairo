# Kairo — offre, quotas et paiement (décidé le 2026-09-27)

## Offre
| Plan | Prix (TTC) | Scoring IA | Deadlines IA | Dossiers « Candidater » | Reste |
|---|---|---|---|---|---|
| Free | 0 € | 10 offres/jour | 5/jour | 3/mois | pipeline, relances, sources illimités |
| Pro mensuel | 12 €/mois | 100 offres/jour | 50/jour | 30/mois | idem |
| Pro annuel | 96 €/an (8 €/mois) | idem Pro | | | |
| Owner (Ben) | abonnement Claude, 0 € API | illimité (limite = abonnement) | | | backend claude-cli, jamais sdk |

- Essai gratuit Pro : 7 jours, carte demandée au Checkout.
- Plafond de sécurité : 4 $ de dépense API par utilisateur et par mois (tous plans). Au-delà : bascule en scoring par règles seul (sans IA) jusqu'au mois suivant, bandeau dans l'app. Jamais de facturation au-delà du prix.
- Positionnement : Huntr ~30-40 $/mois, Teal ~29 $/mois, Simplify Pro ~40 $/mois → Kairo nettement moins cher, cible étudiants.

## Coûts (hypothèses)
- Modèle externes : Claude Haiku 4.5 (1 $/M entrée, 5 $/M sortie), via Batch API (-50 %) + cache du prompt profil (-90 % sur la partie cachée), préfiltre par règles avant tout appel.
- ≈ 0,0015 $ par offre notée → Pro au plafond (3 000 offres/mois) ≈ 4,5 $ → d'où le cap à 4 $ ; usage réel attendu bien en dessous.
- Frais Stripe UE ≈ 1,5 % + 0,25 € par paiement.

## Stripe (sandbox « Environnement de test New business », partagé avec Cortex)
- Produit : `kairo_pro` (metadata : llm_scores_per_day=100, apply_dossiers_per_month=30, deadline_extractions_per_day=50, api_spend_cap_usd_per_month=4)
- Prix mensuel : `price_1UK3iOK9Gza7lBE9pzzTBGld`, lookup_key `kairo_pro_monthly` (1 200 cts EUR, TTC)
- Prix annuel : `price_1UK3iUK9Gza7lBE9r3OsPszu`, lookup_key `kairo_pro_yearly` (9 600 cts EUR, TTC)
- Pas encore de webhook Kairo (celui existant est Cortex). Aucun mode live.

## Reste pour le passage en live (Ben)
- Activer le compte Stripe live (identité, IBAN) — Ben seul.
- Mentions légales / CGV / politique de remboursement, TVA (Stripe Tax ou franchise en base).
- Clés : STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ANTHROPIC_API_KEY dans Vercel — Ben les colle lui-même.
