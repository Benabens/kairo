# Chantier perf-chargement (27/11/2026)

Brief : `~/.cowork-bridge/PROMPT-PERF-COMMUN.md`, axe **chargement** (landing → /login → app, middleware et auth,
JS par route, hydratation, polices, images, scripts tiers, cache, Lighthouse / Web Vitals, mobile 4G).
Worktree `worktrees/perf-chargement`, branche `perf-chargement`, rapport `docs/perf-chargement/RAPPORT.md`.

## Critère de fin (vérifiable)
- Rapport écrit : tableau par gravité ressentie, cause prouvée, correction, avant / après, ce qui reste, « Pour les
  autres axes ».
- tsc, eslint, tests, build verts ; un test garde chaque classe de problème corrigée quand c'est possible.
- PR prête sur `Benabens/kairo` (rebasée sur origin/main) ; PR séparée sur `Benabens/kairo-landing` pour le
  preconnect (si accès). Rien fusionné, rien déployé. Banc arrêté.

## Étapes
1. [ ] Dépendances (`npm ci --include=dev`), banc sur ports 3151 / PG 54507-54512.
2. [ ] Mesures « avant » : prod réelle sans compte (landing `/`, `/fr`, `/mcp`, `/login`) en Lighthouse mobile 4G
       + desktop ; en-têtes de cache ; build local : JS par route (sortie de `next build`, manifestes) ; Lighthouse
       mobile sur les écrans du shell avec la session du banc.
3. [ ] Audit en sous-agents (Sonnet) : imports lourds côté client, code chargé trop tôt, polices / images, scripts
       tiers (Sentry, Analytics, Turnstile), middleware + auth.
4. [ ] Corrections sûres + tests de garde.
5. [ ] Mesures « après », même protocole.
6. [ ] Preconnect landing (PR kairo-landing + source landing-polish signalée).
7. [ ] Rapport, `mp-code-review`, rebase, PR, banc arrêté.

## État
- 27/11 : plan écrit, `npm ci` lancé.
