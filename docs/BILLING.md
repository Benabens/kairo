# Paiement Stripe et quotas — brancher, tester, passer en live

Décisions : `docs/PRICING-DECISIONS.md` — **une seule offre depuis le 19/10/2026 (paywall, plus de plan Gratuit)** :
Pro 150 / 50 / 30, **9 €/mois ou 79 €/an** (grille A, 09/10), **pas d'essai** (payant dès la souscription), plafond
d'API de 4 $ par compte et par mois. Sans abonnement en cours : aucun accès (§ Paywall), aucun quota. Le propriétaire
n'est jamais facturé ni soumis aux quotas (routage `claude-cli`, docs/LLM-ROUTING.md). Stripe est **en live** depuis
le 19/10 (vérifié par Cowork, CLAUDE.md).

## Paywall (19/10/2026)

**Ce qui est fermé sans abonnement en cours** (un compte non propriétaire, `kairo_is_owner()` jamais une adresse) :
tout. La RLS (politique RESTRICTIVE `paywall`, migration 140) ferme chaque table d'un compte et le catalogue ; dans les
deux espaces de fichiers du copilote, plus rien ne se dépose ni ne se remplace (les fichiers se relisent : l'export les rend) ; un déclencheur arrête les RPC `security definer` qui enfilent un travail
(notation, Capture, copilote, appairage) ; le middleware renvoie les pages vers `/abonnement` et répond 402 aux routes
et aux actions ; le shell et l'accueil renvoient aussi (le drapeau de la base suffit) ; les routes de l'extension
répondent 402 (sauf déconnexion) ; les workers ne font plus aucun appel d'IA (`routing.NoSubscription`), la notation
du jour et l'e-mail du jour ne vont qu'aux abonnés. **Rien n'est effacé** : tout revient avec l'abonnement.

**Ce qui reste ouvert** : sa ligne `subscription`, `/abonnement` (choix mensuel / annuel → Stripe Checkout, case CGV et
renonciation à la rétractation), `/api/billing/*` (Checkout, portail, webhook), `/api/account/export` (toutes ses données en
JSON, migration 223 : manifeste 3 par jour, puis `kairo_account_export_page` par curseur, sans `kairo_paywall_guard` — droit d'accès ; un lien d'une heure vers chaque fichier déposé, tous buckets), la déconnexion (`/auth`), `/legal/*`, `/aide/*`, `/login`, `/desinscription` et `/api/alerts/unsubscribe` (migration 225, `kairo_alert_unsubscribe` sans `kairo_paywall_guard` : couper le résumé du jour ne demande pas d'abonnement). La suppression du compte
se demande par e-mail (CGU § 2), lien sur la page.

**Abonnement en cours** — une seule règle, en SQL (`kairo_subscribed`), TS (`lib/paywall.ts`) et Python
(`scoring/routing.py`) : plan `pro`, statut `active` / `trialing` / `past_due` (Stripe relance la carte), période
finie depuis moins de 3 jours (webhook de renouvellement en retard). Résilié : l'accès reste jusqu'à la fin de la
période (Stripe garde `active`), puis `customer.subscription.deleted` le ferme. Impayé au bout des relances
(`unpaid` / `canceled`) : fermé ; la page propose alors le portail (pas un second abonnement). ⚠ `past_due` garde
l'accès pendant toutes les relances de Stripe : vérifier dans Stripe › Settings › Billing › « Manage failed payments »
qu'après la dernière relance l'abonnement est **annulé** (ou « unpaid ») — « leave as past_due » laisserait l'accès ouvert.

**Activer** (Cowork, dans cet ordre) :
1. Migrations **140** et **141** (drapeau faux à l'application : rien ne change pour personne).
2. Fusion + déploiement de l'app. ⚠ Railway redéploie les workers à la fusion : dès ce moment, un compte sans
   abonnement n'a plus d'IA (plus de quota gratuit). Activer le paywall le même jour.
3. `GET /api/billing/diag` connecté en propriétaire : `live: true`, `checkoutClosed: null`, `paywall.ready: true`.
4. Vercel : `KAIRO_PAYWALL=1` (production) puis redéployer — le middleware pose la question ; personne n'est encore
   fermé (la base dit oui à tous tant que son drapeau est faux).
5. `update public.kairo_config set paywall = true;` — effet immédiat : les comptes sans abonnement arrivent sur
   `/abonnement` (« Abonne-toi pour entrer dans Kairo… Tout est conservé »).

**Revenir en arrière** : `update public.kairo_config set paywall = false;` (immédiat, sans déploiement), puis retirer
`KAIRO_PAYWALL`. Cela rend l'app et les données aux comptes sans abonnement, **pas l'IA** : il n'y a plus de plan gratuit
dans le code (workers, quotas) — c'est la décision de Ben, indépendante du drapeau. Retour complet : `supabase/rollback/141_account_export_down.sql` puis `140_paywall_down.sql`.

**Tests** : `scraper/tests/test_paywall_db.py` (deux comptes + propriétaire, toutes les tables, RPC, workers ; une
table d'un compte ajoutée sans la politique `paywall` fait échouer le test), `test_account_export_db.py`,
`test_spend_caps.py` et tests des workers, `app/src/lib/__tests__/paywall*.test.mts`, `billing.test.mts`.
Captures de `/abonnement` sans Supabase : `npm run dev` puis `/abonnement?etat=nouveau|ouvert|fini|impaye|retour|annule|ferme`.

## Ce qui est en place

- Migration **017** (appliquée) : `subscription` (plan free | pro — `free` ne veut plus dire qu'« aucun abonnement » depuis le paywall —, statut Stripe, période, essai,
  `limits` = metadata du produit `kairo_pro`), `billing_event` (idempotence), `billing_secret`
  (jeton interne), `llm_usage.items` ; RPC `billing_apply` / `billing_user_id` (security definer,
  jeton exigé — le webhook n'a jamais besoin de la service-role sur Vercel).
- Quotas **avant** chaque job `sdk` : `scraper/scoring/routing.check_quota()` — plafond de dépense
  (4 $, ou `llm_quota.monthly_usd`) puis quota du plan pour le `kind` (`scoring/plans.py`, metadata
  Stripe prioritaires). Dépassement → job `waiting` jusqu'au jour / mois suivant, jamais d'appel.
- Routes Next.js : `POST /api/billing/checkout` → URL de Checkout (prix par `lookup_key`
  `kairo_pro_monthly`, essai 7 j au premier abonnement seulement, client Stripe réutilisé, case CGV + CGU
  obligatoire avec renonciation à la rétractation — `lib/legal.ts` `checkoutConsentText`) ; `POST /api/billing/portal` → Customer
  Portal ; `POST /api/billing/webhook` (signature vérifiée sur le corps brut, 6 événements, idempotent).
- **Résiliation et reprise** (05/12/2026, compte-legal) : le webhook range `cancel_at_period_end` /
  `cancel_at` (208) ; Réglages dit « Ton abonnement s'arrête le … » avec **Reprendre l'abonnement**
  (`POST /api/billing/resume` : lève `cancel_at_period_end` ou `cancel_at` chez Stripe, sans passer
  par le portail). `GET /abonnement/carte` ouvre le portail sur la mise à jour de la carte (lien de
  l'e-mail « paiement refusé »). E-mails du cycle : `docs/EMAIL.md` › Compte et abonnement.
- **Après le paiement** : `/abonnement?billing=success` attend l'abonnement (une lecture toutes les
  2 s, 40 s au plus), puis se relit : nouveau compte → accueil (« Ton abonnement Kairo Pro est
  actif ») ; compte déjà accueilli → écran « Kairo Pro est actif » (prochain prélèvement, reçu).
- **Description du produit** (`lib/stripe-setup.ts`, mise à jour en live le 05/12) : « Kairo Pro : les
  offres de stage notées par l'IA pour ton profil, ton pipeline, tes relances et ton réseau. Mensuel
  ou annuel, sans engagement. » (plus de « dossiers de candidature », retirés avec le copilote).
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
2. Produit et prix de test existent déjà (`kairo_pro`, `kairo_pro_monthly` ; à recaler à 15 € par
   `bash scripts/setup-stripe-live.sh --test --site …`, qui désactive aussi l'ancien annuel). Les
   metadata du produit (`llm_scores_per_day=100`, `apply_dossiers_per_month=30`,
   `deadline_extractions_per_day=50`, `api_spend_cap_usd_per_month=4`) arrivent dans
   `subscription.limits` à chaque événement d'abonnement.
   Plus simple : `bash scripts/setup-vercel-billing.sh` (saisie masquée, clés jamais écrites sur
   disque ni dans un chat) pose STRIPE_SECRET_KEY, NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
   STRIPE_WEBHOOK_SECRET et ANTHROPIC_API_KEY dans Vercel (production + preview), puis redéployer.
3. Webhook prod : Stripe → Developers → Webhooks → Add endpoint
   `https://app-liart-one-13.vercel.app/api/billing/webhook` (le webhook de TEST créé le 28/09 vise l'ancienne
   adresse ; il continue de marcher depuis la bascule du 09/10, les `/api` n'étant pas redirigés. Le webhook
   LIVE visera `https://app.kairocareer.app/api/billing/webhook`, créé par `scripts/setup-stripe-live.sh`),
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
   `subscription` en `active`, `billing_event` rempli (retour depuis le 19/10 : `/abonnement?billing=success`, qui attend le webhook puis ouvre Kairo).

## Quand le paiement est proposé (garde-fou du 09/10)

`billingClosedReason` (`app/src/lib/billing.ts`) ferme le paiement aux comptes dans un seul cas :

| Clé posée | Inscriptions | Paiement |
|---|---|---|
| test | fermées | ouvert (seul le propriétaire entre, et il ne s'abonne pas) |
| test | **ouvertes** | **fermé** : la carte 4242 donnerait le Pro à tous. Banc d'essai local : `KAIRO_ALLOW_TEST_BILLING=1` |
| live | — | ouvert |

Fermé = bouton « Pro — bientôt » (`checkoutOpen` du résumé d'abonnement) et `POST /api/billing/checkout`
en 503. Les abonnés gardent le portail. Le propriétaire lit la raison dans `/api/billing/diag`
(`checkoutClosed`, `null` quand c'est ouvert).

**SIRET et médiateur** : le 09/10 au soir, Ben a fait retirer la condition qui fermait la vente en live tant
qu'ils manquaient (« j'ai géré ça, ça arrive bientôt »). Les mentions et les CGV écrivent « SIRET : en cours
d'attribution » et « médiateur : adhésion en cours, coordonnées publiées ici dès réception ». Ce qui reste à
publier se lit dans `/api/billing/diag` (`legalPending`) et se complète dans `lib/legal.ts` (`EDITOR.siret`,
`MEDIATOR`) ; `scripts/setup-stripe-live.sh` le rappelle sans s'arrêter.

Le webhook n'applique que les événements de Kairo (marque `app=kairo` posée sur la session et
l'abonnement, ou produit `kairo_pro`) : le compte Stripe sert aussi Cortex. Un compte n'est jamais
retrouvé par l'adresse e-mail du payeur.

## Passer en live (Ben seul, avec ses clés)

Le script fait tout ce qui passe par l'API ; le reste est du dashboard.

1. **Dashboard Stripe** (compte live activé : identité, SIRET, IBAN) :
   - Settings → Business → Public details : nom « Kairo », e-mail de support, **Terms of service URL** =
     `https://<domaine>/legal/cgv`, Privacy policy = `/legal/confidentialite`. Sans l'URL des conditions,
     Stripe refuse la case obligatoire et le Checkout renvoie une erreur.
   - Settings → Billing → Subscriptions and emails : activer les e-mails de facture / paiement échoué ;
     « Manage failed payments » : 3-4 relances puis annulation de l'abonnement. (Pas de rappel de fin
     d'essai : il n'y a plus d'essai.)
   - Settings → Payment methods : carte + Link (les moyens de paiement se règlent ici, jamais dans le code).
   - Pas de Stripe Tax : franchise en base, le prix est le prix total.
   - Settings → Billing → modèle de facture → pied de page par défaut :
     `Benjamin Abensur EI — SIRET … — TVA non applicable, art. 293 B du CGI` (mention obligatoire sur
     chaque facture en franchise en base ; à contrôler sur la première facture réelle).
   - Developers → API keys : créer deux clés restreintes — **mise en place** (Products, Prices, Customer
     portal, Webhook endpoints en écriture ; à révoquer ensuite) et **app** (Checkout Sessions, Customer
     portal, Customers en écriture ; Prices, Products, Subscriptions, Webhook endpoints en lecture).
2. **Répétition sur la sandbox** (recale aussi les prix de test à 9 €/mois et 79 €/an) :
   `bash scripts/setup-stripe-live.sh --test --dry-run --site https://<domaine>` puis sans `--dry-run`.
3. **Live** : `bash scripts/setup-stripe-live.sh --dry-run --site https://<domaine>` (lecture seule), puis la
   même commande sans `--dry-run`. Saisie masquée des deux clés ; le script crée le produit `kairo_pro`
   « Kairo Pro », les prix 9 €/mois (`kairo_pro_monthly`) et 79 €/an (`kairo_pro_yearly`), la configuration de portail de Kairo (metadata
   `app=kairo`, résiliation en fin de période — celle de Cortex n'est pas touchée), le webhook
   `https://<domaine>/api/billing/webhook` (6 événements, version d'API du SDK), puis pose dans Vercel
   (production) `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` et le marqueur `KAIRO_STRIPE_LIVE`. Idempotent ;
   `--rotate-webhook` pour un nouveau secret de signature.
4. `./deploy.sh` depuis un worktree propre : avec le marqueur, il **ne remplace plus** les clés live par les
   clés de test de `.env.local`, et il vérifie les 5 pages `/legal/*` (200) et le webhook (400 sans signature).
5. `GET /api/billing/diag` connecté en propriétaire : en live, lectures seules (prix à 900 eur par mois et 7 900 eur par an, portail,
   webhook) ; `live: true`.
6. Un vrai paiement de bout en bout avec un compte non propriétaire, puis résiliation depuis le portail ;
   vérifier `subscription`, `billing_event`, et l'e-mail de confirmation.

Autres prérequis :
- Médiateur, SIRET, relecture : `docs/LEGAL-TODO.md`.
- `RESEND_API_KEY` + `KAIRO_MAIL_FROM` dans Vercel : sans elles l'e-mail de confirmation de commande
  (`lib/billing-mail.ts`, promis par les CGV § 3) ne part pas.
  Depuis les e-mails v2 (24/11/2026), ce reçu suit le gabarit commun (`docs/EMAIL.md`) : objet
  « Ton reçu Kairo Pro », formule, prix, débit du jour, prochaine échéance (même jour du mois, ou
  le dernier jour d'un mois plus court), bouton « Gérer mon abonnement » (Réglages), puis le bloc
  légal (résiliation, rétractation, CGV, CGU, contact, adresse de l'éditeur gardée), en HTML et en
  texte ; `KAIRO_MAIL_FROM` = `Kairo <connexion@kairocareer.app>`.
- Ouvrir le multi-utilisateur (`docs/MULTI-USER-PLAN.md`) avant toute inscription externe.
- `ANTHROPIC_API_KEY` en secret CI pour le worker `sdk` (docs/LLM-ROUTING.md).
- Surveiller `llm_usage` / `billing_event` la première semaine ; plafond 4 $ à ajuster avec les coûts réels.

## Pages légales

`/legal/mentions`, `/legal/cgv`, `/legal/cgu`, `/legal/confidentialite`, `/legal/cookies` (publiques, hors
garde d'auth), liens en pied de `/login` et de Réglages → Abonnement (`LegalFooter`, réutilisable par la
landing). Le Checkout exige l'acceptation des CGV et des CGU (`consent_collection.terms_of_service =
required`) ; Stripe garde la preuve sur la session (`consent.terms_of_service = accepted`). Points à
compléter par Ben : `docs/LEGAL-TODO.md`.

## E2E du parcours payant (`app/e2e/billing/journey.e2e.mjs`, 06/12/2026)

Script Playwright (`e2e-billing`) qui rejoue tout le parcours contre la base de **STAGING**
(`zuhndkoyaukaycmezzir`) seulement, jamais la prod : inscription par lien magique admin
(`auth.admin.generateLink`, **aucun e-mail envoyé**), onboarding/paywall (`/bienvenue` et une page
protégée renvoient vers `/abonnement` sans abonnement, tarifs 9 €/mois et 79 €/an affichés), puis —
seulement si `STRIPE_SECRET_KEY` (clé de **test**) est posée — paiement Stripe Checkout (carte
`4242 4242 4242 4242`), onboarding réel (les 7 étapes « Plus tard »), Inbox accessible, résiliation
(portail + annulation immédiate par l'API Stripe pour prouver la fermeture sans attendre un mois), et
nettoyage (utilisateur Supabase supprimé, abonnement Stripe restant annulé).

**Lancer en local** :

```bash
cd app
set -a; source ~/.config/kairo/staging-app.env; set +a
npx next build
PLAYWRIGHT=/tmp/kairo-pw/node_modules/playwright/index.mjs node e2e/billing/journey.e2e.mjs [--shots <dossier>]
```

(`playwright@1.63.0` dans un dossier à part, comme `e2e/auth-link/scanner.e2e.mjs` :
`npm i --prefix /tmp/kairo-pw playwright@1.63.0` puis `npx --prefix /tmp/kairo-pw playwright install
chromium` si besoin — jamais installé globalement.)

`--dry-run` : affiche le plan (étapes prévues selon l'environnement déjà en place) sans toucher au
réseau, à Stripe ni à Supabase, et sans lancer l'app — pour relire le script sans dépenser de quota.

**Ce qui est sauté sans `STRIPE_SECRET_KEY`** : les étapes 4 (paiement) et 5 (résiliation) — le script
le dit clairement (« Stripe : étapes 4-5 sautées… ») et sort en 0 après avoir fait 1-3 et le nettoyage.
Une clé **LIVE** posée par erreur est détectée par `GET /v1/balance` (jamais en lisant le préfixe de
la clé) et refusée (sortie 2), avant toute autre action.

**Avec la clé** : le webhook est livré en local par `stripe listen --forward-to
http://127.0.0.1:<port>/api/billing/webhook` (lancé par le script lui-même si la CLI `stripe` est
installée ; sinon étapes 4-5 sautées avec un message clair) — le secret `whsec_…` qu'il affiche est
injecté dans l'environnement de `next start`, jamais écrit sur disque. `BILLING_RPC_SECRET` doit déjà
correspondre à la ligne `billing_secret` de la base de staging (déjà le cas : posé dans
`~/.config/kairo/staging-app.env`).

**Règles dures respectées** : jamais la prod (vérifié avant tout appel admin, refus sinon) ; jamais
d'e-mail envoyé (`generateLink`, pas `signInWithOtp`) ; jamais de secret affiché, journalisé ou
committé ; Playwright headless seulement (`chromium.launch()` par défaut, jamais `channel: "chrome"`
visible) ; adresses de test `e2e-<horodatage>-<aléa>@example.com`.

## État au 28/09 (mode test, clé restreinte) — avant le passage à 15 €

`GET /api/billing/diag` (propriétaire seulement) : clé restreinte `rk_test` OK pour prix (lookup_keys :
kairo_pro_monthly 1 200 EUR, kairo_pro_yearly 9 600 EUR), Customers, Subscriptions, Checkout Sessions
(session d'essai créée puis expirée), Billing Portal (1 configuration), webhooks (endpoint
we_1UK4OoK9Gza7lBE9IOFZfKPd actif, 6 événements) — aucune permission manquante. Le webhook prod
répond 400 « signature invalide » sans signature (secret en place). Reste à jouer par Ben : un
paiement de bout en bout avec un compte non propriétaire (inscriptions fermées → après
docs/MULTI-USER-PLAN.md), ou un événement de test (`stripe login` puis
`stripe trigger customer.subscription.updated`, ou « Send test event » dans le dashboard) pour voir
le 200 et la ligne `billing_event`.

## Compte Stripe dédié à Kairo (22/11/2026)

- Kairo encaisse sur **son propre compte Stripe « Kairo »** (`acct_1UegX0KFbjxTpoPy`), dans l'organisation Stripe « Benabens » qui contient aussi le compte Benabens (Cortex). Même identifiant de connexion, bascule par le menu en haut à gauche du dashboard.
- Même micro-entreprise et même compte bancaire ; nom public « Kairo », libellé bancaire `KAIROCAREER` (court `KAIRO`), support `ben@kairocareer.app`, téléphone non affiché sur les reçus, Radar Lite, ni Stripe Tax ni Managed Payments.
- Mis en place par `scripts/setup-stripe-live.sh` : produit `kairo_pro`, prix `kairo_pro_monthly` (9 €) et `kairo_pro_yearly` (79 €), portail client, webhook `https://app.kairocareer.app/api/billing/webhook`, clés posées dans Vercel (production). Clé de l'app : « Kairo app (Vercel) », restreinte.
- L'ancien webhook Kairo sur le compte Benabens/Cortex est **désactivé** (pas supprimé). Le nouveau compte n'a pas l'Adaptive Pricing : la sentinelle voit le Checkout directement en EUR.
- Vérifié : passage sentinelle du 22/11 22:18 UTC vert (Checkout LIVE à 9,00 €).
