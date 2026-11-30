# Chantier egress Supabase — intégration (session cc-egress, 01/12/2026)

Base en 402 `exceed_egress_quota` depuis le 29/11 ~23:00 UTC (cycle du 13 au 13). Trois sessions ont déjà
ouvert une PR chacune (30/11) : #214 workers (brief A, migration 230), #213 lectures + sauvegarde légère
(brief B, 231), #212 garde-fou du quota + sentinelle (brief C, 230 aussi → collision). Ce chantier les
mesure, les relit, les intègre et les met en prod. Le plan Supabase reste à Ben.

## Étapes
1. Mesurer les sources (logs Railway de kairo-backup / workers / scan, logs Supabase si l'API répond, tailles
   de tables) ; écrire mesuré vs estimé dans `docs/egress.md` § Bilan.
2. Relire #214, #213, #212 (sous-agents Opus en parallèle + relecture ciblée : migrations, cron.py, backup,
   comportement sans migration appliquée et en 402).
3. Intégrer dans l'ordre #214 → #213 → #212 : renuméroter la 230 de #212 en 232, résoudre `docs/egress.md`,
   `scraper/cron.py`, `scraper/db.py`, `scraper/tests/fakes.py` ; rejouer les tests locaux (scraper, app, MCP,
   sentinelle, Postgres local pour 230-232).
4. Combler les trous restants s'il y en a (ex. owner_id à chaque get_client, sondage app/MCP).
5. CI verte (MCP, Sentinelle ; le reste en local), fusion, déploiement (Railway suit main ; app via deploy.sh).
6. Rapport à Cowork ≤ 8 lignes + actions qui restent (migrations au retour de la base, jetons).

## Critère de fin
Les trois PR (ou leur intégration) fusionnées dans main, CI verte, services Railway redéployés sur le bon
commit, app déployée si elle change ; aucune dépendance à une migration non appliquée qui casse la prod.

## État
- 01/12 00:10 : plan écrit, mesures et relectures en cours.
- 01/12 : mesures écrites (`docs/egress.md` § Bilan mesuré) ; #214 → #213 → #212 fusionnées dans
  `egress-supabase`, garde-fou renuméroté 232 ; relectures (3 sous-agents Opus) : 0 bloquant, correctifs
  faits (écoute seulement si la 230 est là, arriéré > 1 passe, Bitwarden kairo+perso, alertes sans état,
  état après l'e-mail, départage par id, reprise légère sans orphelins, repli PGRST202, clé ICU).
  Tests locaux : scraper 2 725 + DB 49, MCP 728, app 1 547 (1 échec = vault iCloud), tsc.
- 01/12 00:28 : PR #215 CI verte (MCP, Sentinelle), FUSIONNÉE (`830eb90a`) ; #212-#214 closes par la fusion.
  Railway redéployé (workers : « pas d'écoute… ancien rythme » + sommeil 402, comme prévu) ; app déployée
  par `deploy.sh` (contrôles verts). **Critère de fin atteint.** Reste hors session : 230-232 au retour de la
  base, `KAIRO_LISTEN_DB_URL`, `SUPABASE_ACCESS_TOKEN`, LaunchAgents du Mac.
