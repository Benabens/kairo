# Mesure produit — l'entonnoir, sans traceur

Décision du 05/12/2026 (chantier analytics-hygiene, `docs/plans/analytics-hygiene.md`). Question posée :
**landing → inscription → onboarding → paywall → paiement → premier usage** (première offre notée, première
candidature, assistant connecté), et où ça décroche. Réponse : tout se lit déjà, sans outil tiers ni cookie,
à partir de trois sources. Aucune donnée personnelle ne sort : des comptes par semaine, jamais une adresse, un
identifiant ni un contenu.

## Où lire chaque marche

| Marche | Source | Commande / endroit |
|---|---|---|
| Visites de la landing, de `/login` (par page, pays, référent) | Vercel Web Analytics (sans cookie, déjà en place, `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-26-analytics.md`) | Vercel › projets `app` et `kairo-landing` › Analytics |
| Inscriptions par source (`?ref=`, `utm_*`), onboarding, activée sous 24 h, active à J7 | `launch_stats()` (191) | `select public.launch_stats();` |
| Inscription → profil rempli → abonnement → offre notée → offre retenue → candidature → assistant connecté → résiliation, **par semaine d'inscription** | `kairo_funnel()` (237) | `cd scraper && bwsr all -- uv run python funnel.py` |
| Paywall → Checkout ouvert → payé / abandonné | Stripe (sessions Checkout) | même commande (ligne « Stripe Checkout »), ou Stripe › Paiements |

`kairo_funnel()` : propriétaire ou clé service seulement (`42501` sinon), propriétaire exclu des comptes,
fonction en lecture (une requête par lancement, aucun sondage). Définitions :

- **profil rempli** = `profile.onboarded_at` posé (fin de `/bienvenue`) ;
- **abonnés** = a souscrit au moins une fois (`subscription.stripe_subscription_id`) ; **payants auj.** = abonnement
  actif, non résilié (y compris `trialing` / `past_due`, qui n'ont pas encore payé) ; **résiliés** = résilié ou résiliation programmée ;
- **offre notée** = le worker a noté au moins une offre pour le compte (`opportunity_user.score`) : automatique,
  sans geste de la personne, dit seulement que la notation a démarré ;
- **offre retenue** = au moins une offre gardée dans le suivi (une ligne `application`, tout statut) : le premier
  vrai geste sur une offre — c'est la marche « premier usage » à suivre ;
- **candidature** = au moins une candidature envoyée (`application.applied_at` ou `submitted_at`) ;
- **assistant** = au moins un consentement OAuth accordé à un client MCP (`auth.oauth_consents`), même révoqué.

Le paywall n'a pas de marche à lui : sans abonnement, tout compte y passe (`docs/BILLING.md` § Paywall). La
part « a vu le paywall et n'a pas ouvert le Checkout » = inscrits − sessions Checkout ouvertes.

## PostHog : pas maintenant, et pourquoi

Le brief demandait PostHog (offre gratuite, hébergement UE, replays masqués) **si l'existant ne suffisait pas**.
Il suffit pour l'entonnoir : chaque marche ci-dessus se compte sans nouveau sous-traitant. PostHog n'apporterait
que les **replays** (voir où une personne hésite sur une page), et ceux-ci imposent :

1. un compte PostHog créé par Ben (offre gratuite, région UE) ;
2. un **bandeau de consentement** avant tout chargement (un replay n'entre pas dans l'exemption CNIL des mesures
   d'audience), avec la page cookies du chantier compte-legal ;
3. PostHog ajouté aux sous-traitants (`lib/legal.ts`, confidentialité), `connect-src` de la CSP ouvert à
   `eu.i.posthog.com`, champs masqués par défaut (`maskAllInputs`, `data-ph-no-capture` sur le contenu).

C'est une décision de Ben (un bandeau sur une app qui n'en a pas). S'il dit oui : compte PostHog UE → clé dans
Bitwarden (`kairo`) → les trois points ci-dessus, en une PR.

## Règles

- Une marche nouvelle se compte d'abord depuis la base (une colonne de `kairo_funnel`, son test dans
  `scraper/tests/test_funnel_db.py`), jamais par un événement envoyé au navigateur.
- Jamais d'adresse, d'identifiant, de contenu de CV ou de candidature dans un rapport ; le test
  `test_the_output_holds_counts_only_no_identifier_or_address` le garde.
- Un traceur qui pose un cookie ou lit le navigateur hors exemption = bandeau d'abord (`docs/OPENING-CHECKLIST.md`).
