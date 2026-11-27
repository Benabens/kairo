# Chantier perf-donnees (27/11/2026)

Objectif : traquer dans toute l'app les lenteurs de la couche de données (waterfalls, N+1, sur-lecture, lectures à
chaque rendu/frappe, lectures restées en actions serveur, squelettes de /cv et /reglages, cache/invalidation, requêtes
SQL lentes, RPC/RLS coûteuses, worker et pagination de l'Inbox). Brief : `~/.cowork-bridge/PROMPT-PERF-COMMUN.md`.

## Étapes
1. [x] Audit en sous-agents (Sonnet) : 4 lots d'écrans de `app/src/app/(shell)/**` + lib/data.ts + RPC SQL.
2. [x] Banc local sur ports propres (app 3131, PG 54577, REST 54580/54581, sim 54582, dir kairo-perfdonnees-pg).
3. [x] Mesures avant (traces gateway : requêtes par écran, vagues ; EXPLAIN ANALYZE des requêtes lourdes).
4. [x] Corrections sûres (pas de migration, pas de changement produit) + test de garde par classe.
5. [x] Mesures après, même banc.
6. [x] tsc / eslint / tests / build ; mp-code-review sur le diff.
7. [x] Rapport `docs/perf-donnees/RAPPORT.md` ; rebase origin/main ; PR prête ; banc arrêté.

## Critère de fin
PR prête (pas brouillon), CI verte (ou état dit), rapport écrit, banc arrêté.

## État
- 27/11 : plan écrit, audit lancé.
- 27/11 : audit fait (4 sous-agents) + banc up (3131). Mesure avant `docs/perf-donnees/mesures/donnees-essai.*`.
  Corrections retenues (sans migration) :
  F1 accountOf copilote : revoked ∥ has_access · F2 attestations : seed ∥ select · F3 Réglages : préchargement des
  lectures restantes · F4 Chemins : reseau_company_keys ∥ 4 lectures · F5 fetchQueueFacts : officialOf ∥ caps/expiries ·
  F6 Vues en vrai : plus de banque entière · F7 fiche question : fetchAnswers ∥ · F8 séance : targets ∥ bank ·
  F9 readTargets : upcoming ∥ apps · F10 /cv : préchargement serveur · F11 person_link colonnes · F12 serverSpace cache().
  Rapport seulement (migration) : shell_bundle sous-requête corrélée, inbox_view 1re page plein scan, inbox_standing,
  readOrganizationNames (tout organization + alias).
- 27/11 (suite) : mesures avant/après 3 passes (`mesures/donnees-{avant,apres}.*`), ajouts F13 leviers du shell ∥
  shell_bundle, F14 pastille Courrier préchargée, F15 Chemins self_tie ∥ Réseau + colonne préchargée, F16 rappels de
  préparation préchargés (Aujourd'hui, Échéances). F11 et F12 abandonnés (voir rapport). Test de garde
  `screen-preload-usage.test.mts`. Rapport écrit. Reste : revue mp-code-review, rebase, PR, banc arrêté.
- 27/11 : revue mp-code-review (2 axes) traitée (takeOnce, thenable React, readPathInput), rebase sur origin/main
  (aff98f10), tsc/eslint/1 526 tests/build verts. Reste : push, PR prête, CI, banc arrêté.
- 27/11 : **TERMINÉ** — PR #200 prête (pas brouillon), CI verte (MCP ; App/Scraper désactivées, vérif locale verte),
  banc arrêté, base kairo_explain supprimée. Rien fusionné, rien déployé, aucune migration.
