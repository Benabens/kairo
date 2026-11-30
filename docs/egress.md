# Egress et quotas Supabase (chantier du 30/11/2026)

## Lectures (brief B, PR egress-lectures)

Novembre 2026 : 5,55 Go d'egress pour un quota de 5 Go par cycle (offre gratuite, cycle 13/11 → 13/12),
donc 402 sur toute l'API jusqu'au 13/12. Cible : **< 1 Go par mois**, sans perte de vitesse perçue ni de
fonctionnalité. Cette section couvre les lectures **hors boucles des workers** (app, MCP, scraper, sauvegarde,
sentinelle, extension) ; les workers (`llm_worker`, `copilot_worker`, `apply_worker`, `capture_worker` :
~20 k + 17 k + 4,3 k requêtes par jour) sont traités par le brief A (`egress-workers`), le garde-fou et les
logs par le brief C (§ Garde-fou, § Logs).

### Comment c'est estimé

La prod n'était pas lisible pendant le chantier (402). Tailles réelles lues par
`supabase inspect db table-stats --linked` : `opportunity` 122 Mo + 17 Mo d'index (~43 300 offres),
`opportunity_user` 29 Mo (~44 100 lectures), `application` ~1 Mo, tout le reste < 1 Mo. Une ligne lue
= la taille brute de ses colonnes en JSON (PostgREST) ou en COPY (`pg_dump`). Le pooler et les connexions
psycopg comptent aussi.

Les chiffres sont des **tailles brutes**. Le client Python (httpx) demande la compression gzip : si Supabase
compte l'egress après compression (non vérifiable pendant le chantier), les octets facturés sont plusieurs
fois plus petits, ce qui explique que la somme brute ci-dessous dépasse les ~700 Mo/jour observés au pire.
L'ordre des postes, lui, ne change pas, ni les gains relatifs.

### Inventaire, trié par octets par jour (avant)

| # | Lecture | Fréquence | Avant (brut / jour) | Après (brut / jour) | Changement |
|---|---|---|---|---|---|
| 1 | Classement planifié, passe 3 par compte (`rerank.py --all` : `my_opportunity`, 20 colonnes, ~43 k lignes ≈ 37 Mo par compte) | scan 06:00 + résumé 08:15, sur ~5 comptes avec profil | 2 × 5 × 37 ≈ **370 Mo** | 2 × (1 + abonnés) × 37 ≈ **75 Mo** (propriétaire seul) | seuls les comptes qui ont accès (même règle que `kairo_has_access`) |
| 2 | Quasi-doublons à chaque ingestion (`db.collapse_fuzzy_duplicates`, toute la vue AVEC description ≈ 70 Mo) | ingestion du scan + passes saison qui trouvent du neuf (jusqu'à 6) | 2 à 6 × 70 ≈ **140-420 Mo** | 2 à 6 × ~3 Mo ≈ **6-18 Mo** | RPC `catalogue_fuzzy_candidates()` (231) : seules les offres dont titre + société reviennent ≥ 2 fois, sans texte (longueur seulement) ; le texte du seul gagnant à la fusion |
| 3 | Classement des passes saison (`rerank.py --stale-facts`, compte du scan) | 5 par jour | 5 × 37 ≈ **185 Mo** | 0 à 2 × 37 ≈ **0-75 Mo** | `--if-changed` : sans annonce relue ni doublon déplacé, la passe 3 est sautée |
| 4 | Sauvegarde nocturne (`pg_dump` de toute la base par le pooler) | 1 par nuit | **150-175 Mo** | 5-8 Mo + 175 Mo / 30 ≈ **11-14 Mo** | légère chaque nuit (catalogue réduit aux offres dont une table dépend), complète une fois par mois (`docs/BACKUP.md` § Complète et légère) |
| 5 | Doublons du classement (`refresh_duplicates` : identifiants des offres décrites, en plus des grappes) | ~8 par jour | 8 × ~2 Mo ≈ **16 Mo** | ≈ **0,5 Mo** | lit les offres SANS description (une poignée), le reste s'en déduit |
| 6 | MCP `meilleures_offres` avec offres suivies exclues (5 000 lignes de classement à chaque appel) | quelques appels par jour | ~5 × 4 Mo ≈ **20 Mo** | ~5 × 0,1 Mo ≈ **0,5 Mo** | suivies lues d'abord, classement par fenêtres de 50-250 lignes, arrêt dès qu'il y a assez d'offres |
| 7 | Mon CV, attente d'une proposition (tout le CV toutes les 8 s) | ~10-20 relectures par proposition | ~3-5 Mo | ~0,1 Mo | `read("cv-queue")` : les 6 colonnes de la file pour les seules lignes en attente |
| 8 | Offres manuelles à enrichir (`registry_jobs.enrich_private_offers`, avec leur texte) | 1 par jour | < 1 Mo | ≈ 0 | filtre en base (sans texte, ajoutées par un compte), plus de description relue |
| 9 | Middleware `kairo_has_access` | chaque navigation | ~0,5 Ko par appel | inchangé | déjà gardé 60 s par compte et par instance (« oui » seulement, jamais de fuite entre comptes) ; une réponse booléenne : rien à gagner en octets |
| 10 | Sentinelle (`select=id&limit`) | 24 par jour | < 0,1 Mo | inchangé | déjà sobre |
| — | Extension du copilote | — | 0 | 0 | ne lit pas la base (passe par l'app) |

**Total du périmètre (brut)** : ~730-1 200 Mo/jour avant → **~95-185 Mo/jour** après, soit environ **÷ 7**.
Ramené au mois : 22-36 Go bruts → 3-5,5 Go bruts ; avec la compression gzip que demandent les clients
(rapport typique 5 à 8 sur du JSON répétitif), de l'ordre de **0,4-1 Go par mois** facturés — à confirmer
sur le tableau de bord Supabase au cycle du 13/12.

Le poste qui reste dominant est le n° 1 (le classement du propriétaire, deux fois par jour) : voir « Reste ».

### Ordre de mise en place

Aucun : la migration **231** (`supabase/migrations/231_egress_lectures.sql`, additive, NON appliquée) peut
venir avant ou après le code. Sans elle, `db._fuzzy_candidates` se rabat sur la vue lue sans description,
puis va chercher le texte des seules offres groupées (déjà ÷ 20 environ). Avec elle, tout le tri se fait en
base. La sauvegarde légère n'a besoin d'aucune variable nouvelle (Dockerfile inchangé) ; la première nuit
après le déploiement écrit une complète si aucune `kairo-backup-*` de moins de 30 jours n'est dans le
bucket.

### Tests

- `scraper/tests/test_egress_db.py` (Postgres local) : la RPC 231 trouve tout groupe que Python formerait,
  sans texte ; offre seule et offre privée exclues ; seul `service_role` peut l'appeler (anon et
  authenticated refusés).
- `scraper/tests/test_dedupe_cleanup.py` : avec et sans la 231, et une autre erreur n'est pas avalée.
- `scraper/tests/test_rerank_accounts.py` : paywall allumé / éteint / illisible, `--if-changed`.
- `scraper/tests/test_backup_light_db.py` : contenu de la légère, restauration d'essai, reprise complète +
  légère, nuit complète puis légère.
- `app/src/lib/__tests__/cv-rest.test.mts` : la file du CV ne rend que les colonnes du worker et rien du
  compte voisin (PostgREST local, deux comptes).
- `mcp/src/kairo/queries.test.mts` : fenêtres demandées et offres rendues de `meilleures_offres`.

### Mode sobre (contrat du brief C, à brancher après sa fusion)

Le mode sobre (`kairo_config.sober_mode`, `scraper/sober.py`, PR egress-garde) n'existe pas encore sur
main : rien n'y est branché ici, pour ne pas lier les deux PR. Ce qu'il voudra dire pour les lectures :
les passes saison sautent leur classement (`rerank.py --stale-facts`), quelle que soit `--if-changed` ; la
sauvegarde reste légère même au-delà de 30 jours (une complète au plus tous les 60 jours) ; le résumé du
jour garde son classement (sinon les verdicts de l'IA n'arrivent pas dans l'e-mail). Rien de coupé
côté app : ses lectures sont déjà à la demande.

### Reste (non fait dans ce chantier)

- **Classement incrémental** (poste n° 1) : la passe 3 relit tout le catalogue du compte pour recalculer
  quelques centaines de lectures. Ne relire que les offres modifiées depuis la dernière passe demande de
  revoir `plan_readings` (copies cachées, médianes) : chantier à part, ~70 Mo/jour bruts en jeu.
- **`router.refresh()` de l'Entraînement** (`question-fiche.tsx` à chaque note, `subject-panel`,
  `subjects-page`, `course-sheet`, `interview-detail`, `veille-page`, `tag-editor`) : chaque appel relit le
  layout entier (`shell_bundle` + `reseau_bundle`). Les remplacer par une relecture ciblée (`read()`) demande
  de passer ces pages en données client ; à mesurer d'abord sur le compte du propriétaire.
- **Plafonds de `shell_bundle`** (2 000 lignes) et `fetchMailAttention` (3 requêtes par navigation) : à
  mesurer en vrai avant d'y toucher.
- **MCP `readReseau`** : tout le réseau relu après chaque écriture du Réseau.
- **Passe de nuit du Mac** (LaunchAgents `com.ben.kairo-*`) : vérifier qu'elle ne double pas le scan Railway.
- **`mail_sync`** (96 passes par jour) : vérifier que ses RPC restent bornées.
- `unstable_cache` / cache HTTP : aucune page publique ne lit la base (`/aide`, `/legal`, `/llms.txt`,
  `/mcp.md` sont statiques ; `/abonnement` lit le compte connecté) : rien à mettre en cache partagé.
- Compression : non vérifiable pendant le 402 ; le client Python la demande déjà, `supabase-js` (app, MCP)
  passe par `fetch` qui la demande aussi.
