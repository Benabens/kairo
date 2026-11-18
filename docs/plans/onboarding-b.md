# Plan — accueil : ne garder que la direction B (16/11/2026)

Brief : `PROMPT-ONBOARDING-B.md` (Cowork). PR #164, branche `onboarding-v2`. Aucune migration.

1. Rebase sur `origin/main` (Scanner retiré de main : rien dans l'accueil n'en dépendait). ✅
2. Retirer A et C : `?v=`, cookie `kairo-onb-v`, `direction.tsx`, `frame.tsx`, ShellA/ShellC, styles et polices de C,
   aperçu `?apercu=1` ; renommer ce qui portait la lettre « b ». ✅
3. Retirer le labo (`mockups/labo-onboarding/`), garder et mettre à jour le rapport. ✅
4. Parcours réel de bout en bout sur le banc local (5 comptes neufs, bureau + 390 px, build de prod). ✅
5. Revue de captures + axe-core, corrections. ✅
6. tsc, eslint, tests, build. ✅
7. Pousser, PR prête, description à jour, serveurs du labo arrêtés.

**Critère de fin** : PR #164 prête, branche poussée, tout vert en local (CI · App désactivée sur GitHub : seules
CI · MCP et Sentinelle tournent).
