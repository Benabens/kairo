# Paiement Stripe et quotas — brancher, tester, passer en live

Décisions : `docs/PRICING-DECISIONS.md` (Free 10 / 5 / 3, Pro 100 / 50 / 30, 12 €/mois ou 96 €/an,
essai 7 jours carte demandée, plafond 4 $ d'API par utilisateur et par mois). Le propriétaire n'est
jamais facturé ni soumis aux quotas (routage `claude-cli`, docs/LLM-ROUTING.md). **Mode TEST
uniquement aujourd'hui** ; aucune inscription publique (RLS 014 conservée).

## Ce qui est en place

- Migration **017** (appliquée) : `subscription` (plan free | pro, statut Stripe, période, essai,
  `limits` = metadata du produit `kairo_pro`), `billing_event` (idempotence), `billing_secret`
  (jeton interne), `llm_usage.items` ; RPC `billing_apply` / `billing_user_id` (security definer,
  jeton exigé — le webhook n'a jamais besoin de la service-role sur Vercel).
- Quotas **avant** chaque job `sdk` : `scraper/scoring/routing.check_quota()` — plafond de dépense
  (4 $, ou `llm_quota.monthly_usd`) puis quota du plan pour le `kind` (`scoring/plans.py`, metadata
  Stripe prioritaires). Dépassement → job `waiting` jusqu'au jour / mois suivant, jamais d'appel.
- Routes Next.js : `POST /api/billing/checkout` `{interval: monthly|yearly}` → URL de Checkout
  (prix par `lookup_key`, essai 7 j, client Stripe réutilisé) ; `POST /api/billing/portal` → Customer
  Portal ; `POST /api/billing/webhook` (signature vérifiée sur le corps brut, 6 événements, idempotent).
- Réglages → **Abonnement** : plan, quotas du jour / du mois, plafond API, boutons Pro / Gérer ;
  bandeau « quota atteint » ; propriétaire = « Owner — abonnement Claude ». Sans clés : boutons
  grisés « bientôt », rien ne casse.
- Tests : `app/src/lib/__tests__/billing.test.mts` (payloads signés de test, mapping, quotas,
  propriétaire), `scraper/tests/test_llm_routing.py` (quotas par plan, plafond 4 $).

## Brancher (Ben colle lui-même, Stripe sandbox « New business »)

1. Vercel (ou `app/.env.local` + `./deploy.sh`, liste blanche à jour) :
   `STRIPE_SECRET_KEY` = clé secrète de **test** (`sk_test_…`), `STRIPE_WEBHOOK_SECRET` (étape 3),
   `BILLING_RPC_SECRET` (déjà généré dans `app/.env.local` et posé dans `billing_secret` — le
   déploiement le pousse ; pour le changer : nouvelle valeur dans `.env.local` **et**
   `insert into billing_secret(value) values ('…')`).
2. Produit et prix existent déjà (`kairo_pro`, `kairo_pro_monthly` / `kairo_pro_yearly`). Les
   metadata du produit (`llm_scores_per_day=100`, `apply_dossiers_per_month=30`,
   `deadline_extractions_per_day=50`, `api_spend_cap_usd_per_month=4`) arrivent dans
   `subscription.limits` à chaque événement d'abonnement.
   Plus simple : `bash scripts/setup-vercel-billing.sh` (saisie masquée, clés jamais écrites sur
   disque ni dans un chat) pose STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
   STRIPE_WEBHOOK_SECRET et ANTHROPIC_API_KEY dans Vercel (production + preview), puis redéployer.
3. Webhook prod : Stripe → Developers → Webhooks → Add endpoint
   `https://app-liart-one-13.vercel.app/api/billing/webhook` (le webhook créé le 28/09 vise l'ancienne adresse,
   toujours servie ; un nouveau webhook viserait `https://kairo-career.vercel.app/api/billing/webhook`),
   événements : `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed` → copier le **signing secret** (`whsec_…`) puis relancer
   `bash scripts/setup-vercel-billing.sh` en ne remplissant que STRIPE_WEBHOOK_SECRET, et redéployer.
   Tant que STRIPE_SECRET_KEY manque en prod, Réglages → Abonnement affiche « Pro — bientôt » (grisé)
   et `/api/billing/checkout` répond 503.
4. En local : `stripe listen --forward-to localhost:3005/api/billing/webhook` (le secret `whsec_…`
   affiché va dans `app/.env.local`), puis `stripe trigger customer.subscription.updated`.
5. Vérifier : Réglages → Abonnement avec un compte **non propriétaire** (tests uniquement : les
   inscriptions restent fermées, donc via un utilisateur créé à la main en base de test) → Pro
   mensuel → carte de test `4242 4242 4242 4242` → retour `/reglages?billing=success`, ligne
   `subscription` en `trialing`, `billing_event` rempli.

## Check-list passage en live (Ben seul)

- Compte Stripe live activé (identité, IBAN) ; clés `sk_live_…` + nouveau webhook live.
- Mentions légales, CGV, politique de remboursement, TVA (Stripe Tax ou franchise en base).
- Ouvrir le multi-utilisateur (`docs/MULTI-USER-PLAN.md`) avant toute inscription externe.
- `ANTHROPIC_API_KEY` en secret CI pour le worker `sdk` (docs/LLM-ROUTING.md).
- Surveiller `llm_usage` / `billing_event` la première semaine ; plafond 4 $ à ajuster avec les coûts réels.

## Pages légales

`/legal/mentions`, `/legal/cgv`, `/legal/confidentialite` (publiques, hors garde d'auth), liens en pied
de `/login` et de Réglages → Abonnement (`LegalFooter`, réutilisable par la future landing). Le
Checkout exige l'acceptation des CGV (`consent_collection.terms_of_service = required`, texte avec
lien). Points à compléter par Ben : `docs/LEGAL-TODO.md`.

## État au 28/09 (mode test, clé restreinte)

`GET /api/billing/diag` (propriétaire seulement) : clé restreinte `rk_test` OK pour prix (lookup_keys :
kairo_pro_monthly 1 200 EUR, kairo_pro_yearly 9 600 EUR), Customers, Subscriptions, Checkout Sessions
(session d'essai créée puis expirée), Billing Portal (1 configuration), webhooks (endpoint
we_1UK4OoK9Gza7lBE9IOFZfKPd actif, 6 événements) — aucune permission manquante. Le webhook prod
répond 400 « signature invalide » sans signature (secret en place). Reste à jouer par Ben : un
paiement de bout en bout avec un compte non propriétaire (inscriptions fermées → après
docs/MULTI-USER-PLAN.md), ou un événement de test (`stripe login` puis
`stripe trigger customer.subscription.updated`, ou « Send test event » dans le dashboard) pour voir
le 200 et la ligne `billing_event`.
