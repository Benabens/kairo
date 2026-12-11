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

En cours (11/12/2026).
