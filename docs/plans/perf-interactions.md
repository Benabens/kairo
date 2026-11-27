# Chantier perf-interactions (27/11/2026)

Brief : `~/.cowork-bridge/PROMPT-PERF-COMMUN.md`, axe **interactions, rendu, motion**. Sessions sœurs :
`kperf-donnees` (données/requêtes), `kperf-chargement` (chargement, bundle, landing → app, mobile) — ne pas toucher.

## Objectif
Chaque élément cliquable de l'app (boutons, onglets, menus, fiches, modales, glisser-déposer du Pipeline, saisie, ⌘K)
répond en < 100 ms ; pas de re-rendu inutile, de liste longue non virtualisée qui rame, de CLS, de flash, de
clignotement de thème ; ouverture/fermeture de modales et tiroirs et transitions cohérentes avec le système de motion
de #192 ; focus et mouvement réduit corrects.

## Étapes
1. [x] Contexte lu (CLAUDE.md, DESIGN.md § Motion, docs/fluidite/RAPPORT.md) — fait.
2. [x] Banc sur ports dédiés : app 3141, pg 54497, rest 54500, postgrest 54501, sim 54502, dir
   `$TMPDIR/kairo-perf-interactions-pg` (le banc lit déjà ces variables).
3. [x] Audit statique en sous-agents (Sonnet) par groupe d'écrans : candidats avec fichier:ligne.
4. [x] Mesure en build de prod (un seul Chromium headless) : INP par interaction (`event` timing), long tasks,
   re-rendus (profiling React build), CLS, flashs de thème — sur les candidats.
5. [x] Corrections sûres (pas de changement produit, pas de migration) + tests de garde.
6. [x] Mesures après, même script.
7. [x] Rapport `docs/perf-interactions/RAPPORT.md`, revue `mp-code-review`, tsc/eslint/test/build verts.
8. [ ] Rebase origin/main, push, PR prête, banc arrêté.

## Critère de fin
PR prête (pas brouillon) avec rapport chiffré avant/après, tests verts en local, banc arrêté.

## État
- 27/11 : audit (15 rapports de sous-agents), banc `interactions-inp.mjs` (22 scénarios, temps de calcul du fil
  principal par geste, compteur de rendus React corrigé), gros compte local `interactions-volume.sql`.
- Corrections : lignes mémoïsées (Inbox, Réseau, Entreprises/Pipeline, Courrier) + gestes stables, recherche du
  Réseau différée (la palette ⌘K est laissée à #201, qui la démonte fermée — focus et Échap à y porter),
  survols qui bougent réservés aux pointeurs fins. Gardes : `app/src/lib/__tests__/interactions-guards.test.mts`.
- Revue mp-code-review (standards + spec) traitée ; mesures avant/après refaites coup sur coup (13:00) ; rapport écrit.
- Reste : rebase, push, PR prête, banc arrêté.
