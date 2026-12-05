# Chantier analytics-hygiene (05/12/2026)

Brief Cowork du 05/12 au soir (tâche `cl-20261205-231734-214c`) : analytics produit, environnement de test,
interrupteurs, bout en bout Playwright en CI. Worktree `worktrees/analytics-hygiene`, branche dédiée par étape.
Chantiers parallèles à ne pas toucher : `admin-backoffice`, `observabilite`, `compte-legal`.

## Objectif
1. Voir le parcours landing → inscription → accueil → paywall → paiement → premier usage (première offre notée,
   première candidature, connexion MCP) et où les gens partent.
2. Un environnement de test gratuit (base Supabase + déploiement Vercel de préversion) qui ne touche pas la prod.
3. Des interrupteurs côté serveur, sans redéploiement : scan, notation IA, sync Gmail, MCP en écriture, inscriptions.
4. Un bout en bout Playwright en CI sur l'environnement de test : inscription → accueil → paywall → Checkout Stripe
   test → accès Pro → résiliation. Déclenché sur PR auth/billing + manuel (quota GitHub gratuit).

## Constat de départ
- Vercel Web Analytics (pages vues, app + landing, sans cookie) : pas d'événements personnalisés en Hobby.
- `signup_attribution` (131) : source des inscrits, compteur propriétaire. Rien sur la suite du parcours.
- Sentinelle (Railway, horaire) : parcours synthétiques EN PROD, Checkout live sans payer.
- Supabase : organisation en offre gratuite, 1 projet sur 2 → un projet de staging gratuit est possible.

## Étapes (une PR chacune)
| # | Étape | Exécutant | Critère de fin |
|---|---|---|---|
| A | Interrupteurs : table `kairo_switch` + RPC, lecture cache 60 s dans l'app, le scraper, le worker, le MCP ; script `scripts/switches.sh` | moi | tests SQL + unitaires verts, migration appliquée, déployé |
| B | Analytics : événements serveur nommés (PostHog UE, derrière `POSTHOG_KEY`), client seulement après consentement (replays masqués), bandeau si nécessaire, textes légaux | moi + relecture `mp-code-review` | aucun e-mail / contenu dans les propriétés (test), inerte sans clé |
| C | Staging : projet Supabase `kairo-staging` (gratuit), migrations, réglages auth ; env Preview Vercel ; Stripe test ; `DEPLOY.md` § Staging | moi | préversion qui répond, connexion sur staging |
| D | Bout en bout Playwright en CI (`ci-e2e.yml`), sur staging : inscription → … → résiliation | moi | run vert en CI, < 8 min |

## Décisions prises (et pourquoi)
- Interrupteurs dans une **table Supabase** plutôt qu'Edge Config : le scraper, le worker Railway et le MCP la lisent
  déjà (une seule source) ; inscriptions = `kairo_config.signup_open` existant (pas de second drapeau).
- Analytics (révisé le 05/12) : **aucun outil tiers** — l'entonnoir se compte depuis la base (`kairo_funnel`, 237) +
  Vercel Web Analytics (haut) + sessions Checkout Stripe ; PostHog seulement pour des replays, qui imposent un
  bandeau : décision de Ben (`docs/ANALYTICS.md`).
- Staging = projet Supabase gratuit séparé ; l'E2E fait tourner l'app sur le runner (`next start` + `stripe listen`)
  plutôt que sur la preview (protégée par le SSO Vercel).

## État
- 05/12 : plan écrit.
- 06/12 : **A fait** — PR #223 fusionnée, 236 appliquée et inscrite en prod, Railway (worker, MCP) redéployé,
  app déployée par l'auto-déploiement de Cowork. Relecture : relance nocturne du Mac et confirmation de tâche MCP
  ajoutées. Essai réel de `switches.py off/on` en prod : impossible tant que la prod est en 402 (egress).
- **B fait** — PR #225 fusionnée, **237 appliquée et inscrite en prod le 06/12** (appel réel en service : 6 semaines,
  comptes seuls) : `kairo_funnel` + `scraper/funnel.py` + `docs/ANALYTICS.md`. Relecture : « offre notée » est
  posée par le worker (automatique) → marche « offre retenue » ajoutée (premier vrai geste). Pas de PostHog.
  Staging porte l'ancienne 237 (sans « offre retenue ») : la rejouer au réveil (`sql.sh -f`).
- **C fait** — PR #224 fusionnée : base `kairo-staging` migrée (001→237), auth réglée, preview
  https://kairocareer-staging.vercel.app (variables Preview posées, `BILLING_RPC_SECRET` propre à staging).
  **En pause** : même organisation que la prod → bloquée par le 402 et mangerait son quota. Reste (Ben) : une
  organisation Supabase à part, puis recréer le projet dedans (DEPLOY.md § Staging).
- **D écrit** (PR #228, workflow vert en CI par le chemin « sauté ») : `app/e2e/billing/journey.e2e.mjs` + `.github/workflows/e2e-billing.yml` (PR auth /
  paiement + à la main, 15 min, saut vert sans secrets). Pas encore joué en vrai : staging indisponible et pas de
  clé Stripe de test Kairo. Reste : clé de test (Ben), secrets `STAGING_*` + `STRIPE_TEST_SECRET_KEY` dans gh
  (session suivante, une fois staging réveillé), un run vert.
