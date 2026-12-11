# Admin v2, lot 1 : la vue du matin

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-lot-1.md`. Direction par défaut : la recommandation
de la recherche (`docs/plans/admin-v2-recherche.md` § e), A + C : « Ce matin » en page d'arrivée, onglets
Comptes / Argent / IA / Santé.

## Objectif

Remplacer l'en-tête éclaté de `/admin` par l'onglet « Ce matin » : une phrase-relevé (ce qui a bougé depuis
hier, le rouge d'abord), « À traiter » (une ligne par sujet, son geste à droite), « Les chiffres » (quatre
chiffres et leur variation sur 30 jours). Les autres onglets reprennent le contenu actuel, sans refonte.

## Étapes

1. Règles pures (`lib/admin/morning.ts`), tests d'abord (`lib/__tests__/admin-morning.test.mts`) :
   lecture défensive du jsonb d'`admin_overview()`, phrase, file « À traiter », quatre chiffres ; cas vides.
2. Chargement : `loadMorning()` = `admin_overview()` + les deux listes déjà lues par la v1
   (`admin_accounts`, `admin_jobs_health`) en un seul `Promise.all`, sans Stripe, sans requête par ligne.
3. Écran : composants par section (`components/admin/morning-*.tsx`, `admin-tabs.tsx`), onglets par segment
   d'URL (`/admin`, `/admin/comptes`, `/admin/argent`, `/admin/ia`, `/admin/sante`).
4. Vérif : tsc, eslint, tests, build ; Playwright sans fenêtre 1440 et 390 sur données semées
   (0 erreur console, 0 débordement) ; design-critique, mp-code-review, prelaunch.
5. PR vers main, CI suivie, non fusionnée.

## Critère de fin

Tests et build verts, captures 1440/390 jointes à la PR, CI verte ou absente constatée.

## Données qui manquent (à noter, pas de migration dans ce lot)

- `admin_overview()` donne les NOMBRES de paiements refusés et d'offerts qui finissent sous 7 jours, pas
  les comptes : les noms viennent d'`admin_accounts` (même aller-retour). Un offert par remise de 100 %
  (pas un essai) n'y est pas visible : il reste compté dans une ligne « autres » qui mène aux Comptes.
- Inscrits sur 30 jours : pas de chiffre du mois d'avant (il faudrait `launch_stats` sur 60 jours ou un
  champ `signups_30d` dans `admin_daily`) : pas de variation affichée pour ce chiffre.
- `admin_jobs_health` (241) ne rend pas `error_kind` : la ligne d'un travail en échec dit le nombre d'essais,
  pas la catégorie (la catégorie est dans `health.jobs_failed_by_kind`, agrégée).

## État

PR ouverte le 11/12/2026, non fusionnée (le brief l'interdit).

- Tests : `admin-morning.test.mts` 20/20 ; app `tsc` propre, `eslint src` 0 erreur (3 avertissements anciens, hors
  diff), `npm test` 1289/1289 (8 sautés), `npm run build` OK.
- Banc local (Postgres + PostgREST + faux Auth `scripts/opening/sim_gateway.mjs`, build de prod, données
  inventées) : Playwright headless 1440 et 390 sur les 5 onglets, 0 débordement, 0 erreur console (le script
  Vercel Analytics, absent hors Vercel, est coupé) ; « Rejouer » remet le travail en file et la ligne quitte la
  liste ; non-propriétaire → 404 sur les 5 onglets. Captures : `docs/plans/admin-lot-1/`.
- Revues : critique de design (copie « aucun n'a fini l'accueil », lien Gmail souligné, cibles 44 px), revue
  standards + spec (adresses partagées, chargeurs réutilisés, focus après Rejouer, ADMIN.md à jour).
- Limites connues, sans migration : inscrits « depuis hier » = différence nette du nombre de comptes ; les listes
  ne savent pas qui est un compte interne ; « Argent » (Stripe en direct) et « Ce matin » (miroir en base) peuvent
  différer jusqu'au prochain webhook.
- Prelaunch : prêt, 0 🔴 (`docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-12-11-admin-lot-1.md`, non versionné).
