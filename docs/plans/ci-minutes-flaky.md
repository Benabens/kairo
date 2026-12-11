# Chantier ci-minutes-flaky (11/12/2026)

Objectif : mesurer les minutes GitHub Actions, économiser sans perdre de couverture, classer chaque
échec des 60 derniers jours, durcir les workflows (versions, permissions, délais).

Critère de fin : rapport chiffré dans la PR, aucun test aléatoire connu restant (ou preuve de non
reproduction), actionlint propre, PR verte.

## Étapes
1. Mesure (runs + jobs de 60 jours, minutes recalculées par job) — fait.
2. Classement des 262 jobs rouges — fait : 241 facturation, 21 causes de code (détail dans la PR).
3. Trou de filtre ci-mcp (copies sync:standing et sync:reseau) : témoin `ci-paths.test.mts` rouge
   puis `paths` complétés — fait.
4. Workflows : actions en Node 24 (v7, setup-uv 10.4.2), `permissions: contents: read`, délais
   mesurés, scrape.yml 130 → 125 min, diagnostic PostgREST réparé — fait.
5. actionlint propre, `npm run verify` du MCP vert (743 tests) — fait.
6. PR + `gh pr checks --watch` — voir la PR.

## Reste (décisions de Ben)
- Rallumer CI · App / Scraper / Bout en bout : ~880 min/mois au total, sous le quota (docs/CRONS.md § CI).
- L'échec unique « PostgREST ne répond pas » (13/10) n'est pas reproduit : 10/10 prêts en 0,5 s en
  local ; le prochain cas affichera enfin les journaux.
