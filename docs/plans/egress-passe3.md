# Chantier egress, 3e passe (05/12/2026)

Brief : `~/.cowork-bridge/briefs/kairo-egress-3.md`. Worktree `worktrees/egress3`, branche `egress-passe3`.
Base Supabase inaccessible (402 jusqu'au 13/12) : code, tests locaux (Postgres + PostgREST locaux),
journaux Railway / Vercel. Exigence de Ben : **zéro perte de qualité** (fraîcheur et couverture du
scrap, classement, vitesse de l'app, MCP) ; ce qui dégraderait n'est pas fait, il est listé.

## Relevé du 05/12 (dashboard, cycle 13/11 → 13/12)

Egress 5,6 / 5 Go · Log Ingestion 2,2 / 1 Go · **Log Query 175,8 / 100 Go** · DB 0,26 / 0,5 Go.

## Faits mesurés en début de chantier

- **Log Query** : `quota_guard.py` (passe `digest`, 08:15) relit **tout le cycle** chaque matin quand
  l'état est illisible (base en 402, 232 absente), avec une requête qui lit tout le texte des journaux
  (`toString(log_attributes)` + `event_message`) : 20 requêtes le 02/12 (1,70 M de requêtes de la
  passerelle relues), 21 le 03/12, 4 le 04/12 (échec « Backend error » au 16/11), 23 le 05/12 (journal
  Railway de `kairo-digest`). Plus les essais de mise au point du 01/12. Le 05/12, seules 693 requêtes
  restaient lisibles : la rétention d'un jour s'applique désormais, la relecture du cycle ne coûte
  presque plus rien d'ici le 13/12, mais **le garde-fou ne peut plus relire un jour passé** : il doit
  lire chaque fenêtre une fois, au fil de l'eau.
- **Sauvegarde légère** : réseau Railway (flux par connexion, nuit du 05/12) : **≈ 21 Mo lus par
  nuit** sur le pooler (comptes 1,3 Mo, données 7,6 Mo, catalogue gardé 12,4 Mo), pas 6 Mo comme
  estimé le 01/12 ; archive de 14 Mo envoyée au bucket. ≈ 0,64 Go/mois + une complète par mois
  (110-205 Mo) ≈ **0,8 Go/mois**.
- Toutes les tables de `public` et `reseau` (97) ont une clé primaire.

## Étapes

| # | Étape | Exécutant | Critère de fin |
|---|---|---|---|
| 1 | Sauvegarde incrémentale (lignes changées + effacements, complète rare), restauration complète + incréments testée en local | moi | tests `test_backup_incr_db.py` verts, `nightly.sh` de bout en bout en local (rclone local) |
| 2 | Scraper : mémoire des empreintes dans un fichier d'état (bucket DÉDIÉ, reconstruit si perdu) | moi | tests verts, lectures mesurées avant / après sur PostgREST local |
| 3 | Logs : garde-fou en fenêtres lues une fois, requêtes de logs bornées, règle agents dans `docs/REGLES.md` | moi | tests `test_quota_guard.py` verts |
| 4 | Cache Vercel des lectures partagées, invalidé à l'écriture | moi + sous-agent d'inventaire | tsc / eslint / tests / build verts, octets et temps mesurés |
| 5 | Compteur par source (même requête quotidienne que le garde-fou) | moi | tests verts, rapport `--report` |
| 6 | Relecture, PR, CI, fusion, déploiement ; `docs/CHANTIERS.md` pour le 13/12 | moi | PR fusionnée, déployée |

## État

- 05/12 : plan écrit, mesures de départ faites, base locale prête (port 54341).
- 05/12 : **1 fait** (commit 98e4dfd4 ; 11 tests verts, chaîne complète + incrémentales + légère
  restaurée depuis le bucket local). **3 et 5 faits** (`quota_guard.py` : fenêtres lues une fois,
  routes, `--report`, `X-Client-Info` ; 37 tests). **2 fait** (`scan_memory.py` + 235 ; 4 tests
  PostgREST + 2 SQL ; 30 offres : 21 041 octets lus sans mémoire, 7 avec ; inerte avant la 235 et le
  bucket `kairo-scan-memory`). **4 refusé** (mesuré : ≈ 25 pages/j de l'app, texte d'offre 5,6 Ko,
  < 0,01 Go/mois à gagner, cache partagé = risque RLS/paywall ; `docs/egress.md` § Cache Vercel).
  Réglages de journalisation Postgres vérifiés (lecture seule) : rien à changer.
  Suite scraper : 3 243 verts, 3 rouges **déjà rouges sur main** (`test_registry.py` ×2,
  `test_coverage_guard.py` : données du registre, hors chantier).
- 05/12 : PR #222, prelaunch (prêt, 0 🔴), relecture Opus : 9 constats, 8 corrigés (2 bloquants de
  la reprise : identifiants `generated always`, offre privée effacée par son adresse ; chaînes à
  recommencer : autre base, frontière hors base, structure changée, table sans clé, étendue > purge ;
  mémoire : horizon venu d'ailleurs, code de décision et projet dans le fichier, lecture à `""`),
  1 documenté (limite de la légère, #213). Bloquants reproduits par les tests avant correction.
  Suite scraper : 3 249 verts (mêmes 3 rouges de main). CI GitHub éteinte : vérification locale.
- Reste : fusion, puis builds Railway (`kairo-backup` ; `kairo-scan` / `kairo-season` / `kairo-digest`
  pour rclone), première nuit incrémentale à lire (« octets lus sur le pooler »).
