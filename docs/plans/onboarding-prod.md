# Plan — PR #164 (accueil, assistant B) jusqu'à la prod (18/11/2026)

Brief Cowork du 18/11 (id 20261118-183102-7961). Aucune migration, Stripe intouché.

1. Fusion d'origin/main (f89c6f68, #179-#183) dans onboarding-v2 — conflits : layout.tsx, legal-footer.tsx, CHANTIERS, REGLES.
2. tsc · eslint src · npm test · build ; banc scripts/opening (1440 + 390) + axe-core sur le code fusionné ; sidebar repliée + carte « Ton profil ».
3. Revue (mp-code-review) : Stripe inchangé, aucune migration, pas de donnée perso, compte accueilli jamais renvoyé dans /bienvenue, propriétaire jamais concerné.
4. prelaunch ; push ; PR MERGEABLE ; squash ; ./deploy.sh depuis un worktree propre sur origin/main.
5. Prod : /login = nouveau cadre (4 temps), journaux Vercel propres, propriétaire → / (pas /bienvenue).

**Critère de fin** : #164 fusionnée, app.kairocareer.app déployée depuis main, vérifications 5 faites.

## État
