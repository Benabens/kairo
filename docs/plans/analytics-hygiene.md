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
- Analytics : événements du parcours **côté serveur** (pas de traceur dans le navigateur → pas de consentement
  ePrivacy) ; identifiant = HMAC du compte (jamais l'e-mail ni l'uuid brut).

## État
- 05/12 : plan écrit, exploration en cours.
