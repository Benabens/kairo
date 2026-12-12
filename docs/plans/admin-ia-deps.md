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

## Dépendances : constat (12/12/2026)
`npm audit` dans `app/` : **14** (10 modérés, 3 hauts, 1 critique) → **2** (1 modéré, 1 haut), tous deux le même
`postcss` imbriqué dans `next` (la seule sortie proposée est Next 16 : écartée). `package.json` inchangé, pas d'`overrides`.
Méthode : les seules entrées désignées par l'audit sont retirées du lockfile de main, puis `npm install --package-lock-only`
les résout (`npm audit fix` remuait 73 paquets, dont `@babel/*` ; ici 23 changés, 12 doublons retirés, aucun ajouté).
Binaires par plateforme identiques : 151 (75 linux, 19 darwin). Montées majeures TRANSITIVES, imposées par les
correctifs, toutes hors du code de l'app (lint, outil `shadcn` en ligne de commande) : `minimatch` 10 → 11, `ts-morph`
26 → 28, `@ts-morph/common` 0.27 → 0.29, `@shadcn/registry` 0.2 → 0.3.

**dompurify** (3.4.17 → 3.5.1) : seul paquet de la liste servi au navigateur, par mermaid (`components/cv/mermaid.tsx` :
`securityLevel: "strict"`, `flowchart.htmlLabels: false`, chargé au premier diagramme, `/cv` et `/cv/imprimer`). Le
texte d'un schéma vient de la personne ou d'une proposition du modèle. **Pas exposé** : les deux avis de 3.4.x portent
sur `SAFE_FOR_TEMPLATES`, que ni Kairo ni mermaid 12.2.0 ne posent, et qu'un texte de schéma (directive `%%{init}%%`,
en-tête YAML) ne peut pas poser (`admin-ia-deps/mermaid_check.py`, avec témoin).
