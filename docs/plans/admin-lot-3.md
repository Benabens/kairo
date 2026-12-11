# Admin v2, lot 3 : les onglets « Argent » et « IA »

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-lot-3.md`. Références : `docs/plans/admin-v2-recherche.md`
§ (d) 3, 4, 5 et § (e) (Direction B = densité de l'onglet Argent), maquette du labo (PR #259, « tableau + courbe
90 jours »), code du lot 1 (`lib/admin/morning.ts`, `components/admin/morning-*.tsx`).

## Objectif

`/admin/argent` : les chiffres de l'argent en tête (revenu mensuel, abonnés payants, par abonné, départs du mois
« 1 sur 4 », revenu perdu du mois), une courbe du revenu mensuel sur 90 jours, « Ce qui a changé » sur 30 jours
(5 lignes qui déplient leurs comptes), renouvellements annuels, paiements refusés, offerts, d'où viennent les
abonnés ; le détail Stripe (encaissé, remboursé) seulement dans un pli chargé à la demande.

`/admin/ia` : la dépense du mois en € face au plafond et la fin de mois, « Par usage », « Les plus coûteux »,
« Au plafond », les échecs du mois par catégorie (et les travaux à reprendre, gardés de la v1).

## Données : ce que la 245 donne, ce qui manque

`admin_overview()` (245) suffit pour les chiffres de tête, la courbe (`money.mrr_90d`), les mouvements du MOIS, les
nombres de renouvellements / offerts / refusés et les 10 comptes les plus coûteux. Il manque, sans quoi l'écran
mentirait ou se tairait :

- les mouvements sur 30 jours glissants (la 245 n'a que le mois civil, 50 lignes) et les comptes derrière ;
- les NOMS derrière les nombres : renouvellements annuels, paiements refusés, offerts (dont remise de 100 %) ;
- les abonnés payants par source d'acquisition (règle de la part mensuelle, pas `kairo_subscribed`) ;
- le coût du mois par usage (`llm_usage.kind`), les comptes au plafond par compte (4 $ du plan Pro ou
  `llm_quota`), les échecs du MOIS par catégorie (la 245 : 14 jours).

→ migration ADDITIVE `247_admin_money_ai.sql` : deux RPC en lecture, gardées (`admin_guard`), `admin_money_detail()`
et `admin_ai_detail()`. NON appliquée (l'orchestrateur l'applique avant la fusion). Sans elle, l'app ne casse
pas : les sections qui en dépendent affichent « — » et une phrase.

Appels par onglet : Argent = `admin_overview` + `admin_money_detail` (2) ; IA = `admin_overview` +
`admin_ai_detail` + `admin_jobs_health` (3). Stripe : un seul appel serveur, à l'ouverture du pli.

## Étapes

1. Tests d'abord (mp-tdd), règles pures : `lib/admin/money.ts` (série 90 j avec jours manquants, mouvements
   groupés, « 1 sur 4 », revenu perdu, par abonné, sources, échelle de la courbe) et `lib/admin/ai-cost.ts`
   (projection, par usage, en perte, au plafond, échecs par catégorie, cas vides).
2. Migration 247 + test SQL (`tests/pg`, non-propriétaire refusé, règles vérifiées sur un jeu écrit à la main).
3. Chargeurs (`server.ts`, ajouts en fin de fichier), pages, composants `components/admin/money-*.tsx`,
   `ai-*.tsx`, styles dans `styles/admin-argent.css`.
4. Pli « Détail des paiements » : action serveur à part (`app/admin/argent/actions.ts`), Stripe en lecture.
5. Vérif : tsc, eslint, tests, build ; banc local (Postgres + PostgREST + faux Auth) ; Playwright headless
   1440/390 ; design-critique, mp-code-review, prelaunch.
6. PR vers main, CI suivie, non fusionnée.

## Critère de fin

Tests et build verts, captures 1440/390 dans `docs/plans/admin-lot-3/` jointes à la PR, CI verte ou absente
constatée, `docs/ADMIN.md` à jour.

## État

Fini le 11/12/2026, PR ouverte, NON fusionnée. **Migration 247 NON appliquée** : Cowork l'applique avant le
déploiement de l'app (sans elle, les sections par compte disent « pas encore lisible en base », rien ne casse).

- Tests : SQL 64 passés (247 + v2 + safeupdate + paywall, Postgres local) ; app 1345 passés / 1347 (2 ignorés),
  tsc, eslint (0 erreur), build verts ; banc Playwright headless 1440/390 : 32/32 (`bench-report.json`).
- Banc : `docs/plans/admin-lot-3/bench/run.sh` (base locale, PostgREST, faux Auth, données inventées,
  Playwright sans fenêtre 1440 et 390 : survol, clavier, Échap, jour isolé, « Départs » déplié, pli Stripe
  sans clé, non-propriétaire → 404, 0 erreur console, 0 débordement).
- Critique des captures : `critique.md` (revenu perdu en €, marge visible à 390, cibles de 44 px, « Par
  appel » au millième). Revue mp-code-review : jour isolé dessiné en point, $ de la projection au survol,
  « Au plafond » aligné sur `check_quota` (abonnement en cours), date d'ouverture des paiements tirée d'une
  seule constante, `NEAR_CAP` partout, `AccountLink` commun.
- Prelaunch : 0 🔴 (rapport local `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-12-11-admin-lot-3.md`) ;
  🟠 `npm audit` (failles déjà présentes sur main, lockfile inchangé).
- Laissé tel quel (choix ou hors lot) : un compte qui ne paie pas n'est jamais « en perte » (marge « — ») ;
  petits lecteurs `obj/arr/num` en trois copies (`morning.ts` hors lot) ; `movements_30d` borné à 500 ; dates
  Zurich dans les listes et UTC sur la courbe.
