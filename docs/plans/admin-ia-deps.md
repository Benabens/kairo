# admin-ia-deps : pli des travaux dans l'onglet IA au téléphone + dépendances de `npm audit`

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-ia-deps.md`. Branche `loop/admin-ia-deps`, depuis main 2723fc23.

## Étapes
1. Base : `npm ci`, `npm audit` avant (JSON gardé hors dépôt), banc du lot 5 sur main.
2. Pli : vérification navigateur rouge d'abord (`admin-ia-deps/jobs_fold_check.py`, par `KAIRO_BENCH_EXTRA`), puis composant
   partagé `components/admin/jobs-fold.tsx` (IA et Santé), CSS dans `styles/admin-finition.css` (chargé par le layout). Commit 1.
3. Dépendances : montées dans les plages semver déclarées seulement, lockfile ; binaires linux + darwin vérifiés par diff ;
   mermaid vérifié en navigateur sans fenêtre. Commit 2.
4. Vérifier : tsc, eslint, tests, build, `npm ci`, banc 1440 + 390, design-critique, mp-code-review, prelaunch.
5. PR vers main, non fusionnée.

Aucune migration, rien sur Stripe, rien contre la prod, aucun déploiement.

## Critère de fin
Contrôles verts, banc tout vert à 1440 et 390, capture avant / après de l'IA à 390, `npm audit` avant / après dans la PR,
prelaunch 0 bloquant, PR ouverte.
