# Chantier egress-max — réduire au maximum l'egress Supabase, sans perte de qualité (01/12/2026)

Brief : `~/.cowork-bridge/briefs/kairo-egress-max.md`. Base en 402 jusqu'au 13/12 (offre gratuite gardée,
pas de données déplacées vers Railway). Suite du chantier `egress-supabase` (PR #215 en prod :
sauvegarde légère/complète, workers en LISTEN après la 230, garde-fou 232, lectures 231).
Exigence n° 1 : rien perdu (fraîcheur et couverture du scrap, classement, vitesse, MCP) ; tout compromis
est listé, pas fait.

## Étapes
1. Mesurer ce qui est mesurable sans la base : nuit légère du 01/12 (journal `kairo-backup`, RX Railway),
   RX des services depuis le déploiement ; inventaire du code (app + MCP, scraper, Storage).
2. Sauvegarde ciblée : vérifier la légère en prod (taille réelle), exclure ce qui se régénère
   (journaux, files de jobs finies…) si ça pèse ; restauration testée en local.
3. App + MCP : colonnes explicites, pagination, agrégats côté base, cache court sûr (jamais entre comptes).
   Mesure avant/après (octets par écran) sur Postgres local + PostgREST local.
4. Scraper : écritures sans renvoi de lignes (`returning=minimal`), empreinte par offre pour n'écrire
   que ce qui change, même couverture / fréquence.
5. Images (Storage) : compression + cache longue durée, si le poste pèse.
6. Garde-fou : seuils 50 % et 80 %, e-mail ops.
7. Autres sources repérées.
8. Tests + typecheck + CI, relecture (sous-agent Opus), PR, fusion, déploiement (Railway suit main,
   app par `deploy.sh`). Ce qui dépend de la base → `docs/CHANTIERS.md` pour le 13/12.

## Critère de fin
PR(s) fusionnées dans main avec chiffres avant/après, CI verte (MCP, Sentinelle) + tests locaux verts,
Railway redéployé sur le bon commit, app déployée si elle change ; aucune dépendance à une migration
non appliquée qui casse la prod ; actions du 13/12 écrites dans `docs/CHANTIERS.md`.

## Mesures (01/12, lecture seule : journaux `edge_logs` du 26-28/11, RX Railway, tailles en SQL)
- Sauvegarde légère du 01/12 : **6 Mo lus** (RX `kairo-backup`), archive 14 Mo, 8 855 lignes ; la complète
  lisait 111-205 Mo. Item 1 du brief déjà fait par #213 : rien à refaire, chiffre à écrire.
- Passe 3 du classement (`rerank.py`, `my_opportunity` × 20 colonnes) : **40 Mo bruts par compte et par
  passe** ; comptes relus au 01/12 = propriétaire + 2 abonnés (dont le compte de la sentinelle) → ~6-8 passes
  par jour ≈ 240-320 Mo bruts/jour. Premier poste restant de loin.
- Passe 2 (`_CLUSTER_SELECT`, tout le catalogue) : ~6,5 Mo bruts par passe, 3-7 par jour.
- Ingestion `_fetch_by` (avec `description`) : 7 064 lignes le 28/11 ≈ 21 Mo bruts/jour.
- Shell de l'app, compte du propriétaire : `shell_bundle` **1,36 Mo** (dont `tracked.dossier` 748 Ko pour
  36 candidatures, `runs` 122 Ko, `events` 60 Ko, `activities` 43 Ko), `reseau_bundle` **490 Ko** (dont
  `offers` 364 Ko) ; 7-12 appels/jour du propriétaire (26-27/11). Sentinelle : 5,7 Ko (négligeable).
- Storage : images Veille rares (7 fiches), 63 captures d'entretien ; URL signée refaite à chaque affichage.
- Réseau MCP / contacts : tables minuscules (10 personnes) → négligeable, noté seulement.

## Décisions
- Passe 3 incrémentale EXACTE : empreinte par ligne calculée en base (ligne + groupes de doublons + suivi),
  rangée dans `opportunity_user.rank_input` ; seules les lignes dont l'empreinte a bougé (et leurs groupes)
  sont relues. Repli = passe complète (migration absente, version du profil changée). Test d'équivalence
  complète = incrémentale sur Postgres local avec mutations aléatoires.
- `_fetch_by` : empreinte du texte (`description_md5`, colonne calculée) au lieu du texte.
- Écritures sans renvoi (`returning=minimal` / colonnes utiles seulement).
- Shell : `dossier` sorti du bundle → **ABANDONNÉ** (02/12) : `application_save` écrit `dossier = excluded.dossier`,
  une clé absente effacerait le dossier ; gain ≈ 0,03-0,05 Go/mois réels. Listé dans `docs/egress.md`.
- Images : **ABANDONNÉ** (mesuré négligeable ; URL plus longues = compromis de sécurité).
- Raccourcis de la 233 en panne (délai, base muette) → passe complète, jamais une passe ratée.
- Garde-fou : seuils 50/80 → fait par la PR #217 (autre session, `egress-garde-v1`) ; mon commit retiré (conflit).

## État
- 01/12 : plan écrit ; inventaire (3 sous-agents Sonnet) + mesures faites ; garde-fou 50/80 fait (tests verts).
- 02/12 : passe 3 incrémentale + élection sautée + `description_md5` (233, testée local : SQL, PostgREST,
  retours arrière) ; écritures sans renvoi ; repli sur panne ; suite scraper verte (3 800 tests, 3 rouges
  déjà sur main : registre / couverture) ; bilan dans `docs/egress.md`, actions du 13/12 dans CHANTIERS.
  Reste : relecture (Opus), PR, CI, fusion, vérification du redéploiement Railway.
- 02/12 : PR #218. Relecture Opus : incrémental exact (aucun agrégat global) ; 3 trous mineurs corrigés
  (entrées brutes du profil dans l'empreinte, code lu à l'import, texte identique renvoyé). Seuils 50/80
  laissés à #217 (fusion simulée sans conflit). Tests locaux : scraper 3 805, REST 69 + app 58, app 1 560
  sur base neuve (140 migrations). Pas de CI GitHub sur scraper/ et supabase/ (désactivée).
- 02/12 : PR #218 fusionnée (main `64c46a6d`), Railway redéployé (kairo-scan, kairo-digest, kairo-season,
  kairo-llm-worker, kairo-copilot, kairo-apply : SUCCESS). Chantier clos ; reste la 233 le 13/12 (CHANTIERS).
