# Egress et quotas Supabase (chantier du 30/11/2026)

Le 30/11/2026, le projet `ealoldcwufvzytyhonpi` (plan gratuit, cycle du 13/11 au 13/12) a passé son
quota d'egress (5,55 Go / 5 Go) et d'ingestion de logs (2,17 Go / 1 Go) : tous les services
répondent 402 jusqu'au 13/12. Objectif : tenir LARGEMENT dans le plan gratuit (< 1 Go/mois
d'egress, < 1 Go/mois de logs) sans rien perdre en vitesse perçue ni en fonctionnalité.
Trois briefs : A (workers), B (lectures de l'app), C (garde-fou et logs, ci-dessous).

## Bilan mesuré (01/12, intégration des briefs A/B/C)

Sources des chiffres : journaux du projet (`edge_logs` du 28/11, dernier jour plein avant le 402),
trafic entrant des services Railway (`NETWORK_RX_GB`, 7 jours au 01/12 ; c'est ce que Supabase leur
envoie, plus TLS et en-têtes, plus tout autre site lu : une borne haute de leur egress Supabase) et
journal de `kairo-backup`. Le tableau de bord Supabase (5,55 Go au 30/11, cycle commencé le 13/11)
n'est pas lisible par API ; le garde-fou l'estime depuis les journaux (§ Garde-fou › Estimation).

| Source | Mesure | Go/mois (avant) | Après cette intégration |
|---|---|---|---|
| Sauvegarde de nuit (`pg_dump` complet, `kairo-backup`) | **mesuré** : 111-205 Mo lus par nuit (RX Railway des nuits du 29 et 30/11, archive de 58 Mo) | **≈ 4,5** | légère chaque nuit, complète tous les 30 j : ≈ 0,5 (estimé, à mesurer à la 1re nuit) |
| Sondage des files par les workers (`llm_job`, `copilot_run`, `apply_job_claim`) | **mesuré** : 41 285 requêtes le 28/11 = 83 % des 49 495 requêtes du jour ; RX Railway ≈ 100 Mo/j (`kairo-llm-worker`) + ≈ 85 Mo/j (`kairo-copilot`) + ≈ 20 Mo/j (`kairo-apply`) | 1 à 6 (1 = corps + en-têtes estimés par A, 6 = RX Railway brut) | ≈ 0,05 une fois la 230 appliquée et `KAIRO_LISTEN_DB_URL` posée ; **rien ne change avant** |
| Scraper (classement `rerank`, quasi-doublons, enrichissements ; `kairo-scan`, `kairo-season`) | estimé (B) : 0,7-1,2 Go/j bruts, gzip ÷ 5-10 ; RX de `kairo-scan` dominé par le scraping des sites (0,16 Go/j même en 402) | ≈ 0,5-1 | ≈ 0,1-0,2 |
| App (Vercel) + MCP + sentinelle | **mesuré** : ≈ 4 500 requêtes/j (9 %) ; octets non mesurables (`content_length` absent des journaux) | estimé < 0,5 | sentinelle ÷ 4 sur les écrans de l'app |

Le 402 ne coupe que l'API : `pg_dump` passe par le pooler et a encore tourné la nuit du 30/11.
Les journaux (2,17 Go / 1 Go) viennent pour 83 % du même sondage (une entrée par requête).

**Conclusion** : avec la sauvegarde légère (effet dès le déploiement) et le réveil par la base (effet
après la 230), l'egress attendu est de l'ordre de 1 Go/mois, journaux ≈ 0,1 Go : l'offre gratuite
suffit. Pro (25 $/mois, 250 Go) ne sert qu'à rouvrir la base avant le 13/12.

## 3e passe (05/12) : sauvegarde incrémentale, mémoire du scan, journaux lus une fois

Relevé du 05/12 (cycle 13/11 → 13/12) : egress 5,6 / 5 Go, ingestion de logs 2,2 / 1 Go, **lecture
de logs 175,8 / 100 Go**, base 0,26 / 0,5 Go ; API en 402 jusqu'au 13/12. Exigence de Ben : **zéro
perte de qualité** (fraîcheur et couverture du scan, classement, vitesse de l'app, MCP) ; ce qui
dégraderait n'est pas fait, il est listé. Plan et état : `docs/plans/egress-passe3.md`.

| Poste | Avant (mesuré) | Après | Mesuré ou estimé | Effet |
|---|---|---|---|---|
| Sauvegarde de nuit | légère ≈ 21 Mo/nuit (réseau Railway, nuit du 05/12) + complète ≈ 150 Mo/mois ≈ **0,8 Go/mois** | incrémentale ≈ 1-4 Mo/nuit, une légère toutes les 7 nuits, complète mensuelle : ≈ **0,3 Go/mois** (**−0,5**) | légère mesurée ; incrémentale estimée (`pg_stat_user_tables` sur 159 jours : ≈ 6 % des offres et des lectures écrites par jour, le reste < 0,3 Mo/j), mesurée à la 1re nuit | au déploiement (1re nuit : légère, faute d'état ; ensuite incrémentale) |
| Ingestion du scan (`db._fetch_by`) | 21 Mo/j avant la 233 (7 064 offres revues le 28/11), ≈ 4 Mo/j après | ≈ 0,4 Mo/j (**−0,1 Go/mois**) | PostgREST local : 30 offres revues, 21 041 octets lus sans mémoire, 7 avec | après la 235 + bucket `kairo-scan-memory` (13/12) |
| Lecture des journaux (« Log Query ») | 175,8 Go sur le cycle (garde-fou sans état relisant tout le cycle chaque matin) | ≈ 2-5 Go/mois, ≈ 0,3 après la 230 | estimé (un jour de journaux relu par jour) | au déploiement (`kairo-digest`, 08:15) |
| Ingestion des journaux | 2,2 Go (83 % : sondage des workers) | ≈ 0,4 Go/mois après la 230 (brief A) ; +≈ 30 Mo/mois d'en-tête `X-Client-Info` | estimé | 230 + `KAIRO_LISTEN_DB_URL` (13/12) |
| Cache Vercel (offres, entreprises, leviers, guides) | ≈ 25 pages de l'app par jour (Web Analytics, 15-28/11 : 350 vues), texte d'une offre 5,6 Ko en moyenne | **non fait** : < 0,01 Go/mois à gagner (ci-dessous) | mesuré | — |

**Total attendu après le 13/12** (230 à 235 appliquées) : sauvegarde ≈ 0,3 + workers ≈ 0,05 + scraper
≈ 0,1 + app/MCP/sentinelle < 0,5 ≈ **0,6-1 Go/mois d'egress**, journaux ≈ 0,4 Go/mois ingérés et
≈ 0,3-5 Go/mois lus : largement dans l'offre gratuite. Vitesse : rien ne change côté app ; le scan
relit ≈ 90 % de lignes en moins (un aller-retour de quelques millisecondes au lieu de ~90 lots de 80).

### Sauvegarde incrémentale

`docs/BACKUP.md` § Incrémentales : chaîne base (complète ou légère) + au plus 6 incrémentales, état
des clés en clair dans le bucket (empreintes, aucune donnée), reprise base + incrémentales testée en
local à l'identique (`scraper/tests/test_backup_incr_db.py`). Les octets lus chaque nuit sont mesurés
dans le conteneur et donnés au garde-fou (`quota_guard.pooler`), qui ne les devine plus.

### Mémoire du scan

`scraper/scan_memory.py` + migration 235. L'ingestion relisait chaque offre que le scan revoyait (la
ligne et la lecture du compte, ~7 000 par jour) pour décider si elle avait changé. Cette décision est
une fonction pure de ce que le scan apporte et de la ligne en base (`_merge`, `_changed` ; aucune
horloge). La mémoire garde, pour chaque offre trouvée **inchangée par son empreinte d'upsert** : son
id, l'empreinte de ce que le scan apportait, l'horizon de la lecture (xmin de l'instantané, pris
AVANT toute lecture de la passe) et si la lecture du compte avait une valeur. À la passe suivante,
une offre rapportée à l'identique est envoyée à `kairo_catalogue_delta` (de l'ingress, gratuit), qui
ne rend que celles à relire : effacées ou devenues invisibles (`gone`), ou dont la ligne ou la
lecture du compte a été écrite depuis l'horizon, par n'importe qui (`xmin`), ou dont la lecture a
disparu (`changed`). Les autres reçoivent la décision qu'elles auraient reçue : inchangées.

- **Ce qui n'est jamais retenu** : une ligne écrite (son écriture la fera relire une fois), une
  ligne rapprochée par adresse ou par clé d'annonce, une ligne reprise par une autre du même lot.
  L'ordre du lot et la règle « la première fait foi » sont gardés.
- **Où elle vit** : un fichier par compte (`<compte>.json.gz`, ≈ 2 Mo pour 40 000 offres :
  identifiants, empreintes, numéros). Sur Railway, dans un bucket **dédié** `kairo-scan-memory`
  (`KAIRO_MEMORY_S3_*`, rclone ; jamais le bucket des sauvegardes : le scraper n'a pas à pouvoir les
  effacer) ; sans lui, pas de mémoire (le disque ne survit pas à la passe). Sur le Mac,
  `~/.cache/kairo/scan-memory`. Deux passes en même temps (scan, saison) : fusion entrée par entrée,
  chacune revérifiée par la base avant de servir.
- **Repli** : mémoire perdue ou illisible, migration 235 absente, base muette sur la vérification →
  tout est relu comme avant, et la mémoire se refait. `KAIRO_SCAN_MEMORY=0` l'éteint. Entrées non
  revues depuis 30 jours oubliées.
- **Elle repart de zéro** (relecture du 05/12) quand le code qui décide change (empreinte de
  `db.py`, `personal.py` et des colonnes du classement : une passe relit tout, une fois, après un
  déploiement qui touche `db.py`) ou quand la base change (projet de `SUPABASE_URL`). La 235 fait
  relire toute entrée dont l'horizon est plus loin que le prochain numéro de transaction (retour
  dans le temps, PITR, reprise). Une lecture qui ne porte que des textes vides compte comme une
  lecture : son effacement fait relire.
- Limite connue : l'appartenance au propriétaire (`kairo_owner_id`) qui changerait ne fait pas
  relire (elle ne change jamais). Tests : `scraper/tests/test_scan_memory_rest.py` (PostgREST local :
  offre intacte non relue ; faits retouchés, note changée, lecture effacée, offre effacée → relue et
  même décision qu'avant ; apport changé ; mémoire perdue ; 235 absente ; bucket dédié sur Railway).
- Non fait : la lecture des notes réutilisables avant le scoring (`fetch_scored_opportunities`,
  colonnes courtes) et `known_urls` (adresses des connecteurs) : quelques Mo par jour, même
  mécanisme possible plus tard si le garde-fou les montre en tête (`quota_guard.py --report`).

### Cache Vercel : non fait, et pourquoi

Les écrans visés (offres, entreprises, leviers) lisent des **lectures du compte** (note, suivi,
leviers de la personne) : un cache partagé servirait à l'un ce que la RLS et le paywall réservent à
l'autre ; par compte, il ne partage rien (≈ 25 pages vues par jour en tout). Seul le texte d'une
offre est commun (5,6 Ko en moyenne, 9 Ko au 90e centile, 23 480 offres) : même à 25 fiches ouvertes
par jour, ≈ 4 Mo/mois. Il est écrit par le scraper, qui n'a aucun moyen d'invalider un cache Vercel
sans une route de revalidation authentifiée de plus. Les guides du MCP sont dans le code, sans
lecture de base ; le MCP tourne sur Railway, hors du cache de Vercel. Gain < 0,01 Go/mois contre
un risque de fuite et de texte périmé : refusé (exigence « zéro perte de qualité »). Les vrais
postes de l'app ont été traités par le brief B (`shell_bundle`, `inbox_view`, perf #200-#202).

## egress-max (02/12) : classement incrémental, texte par empreinte, écritures sans renvoi

Brief `kairo-egress-max` : réduire encore, sans rien perdre (fraîcheur, couverture, classement, vitesse,
MCP). Plan : `docs/plans/egress-max.md`. Chiffres « avant » **mesurés** en prod (lecture seule, 01-02/12 :
tailles en SQL, journaux Railway des passes) ; « après » **estimés** tant que la 233 n'est pas appliquée
(base en 402) : à mesurer le 13/12 (journal « N offre(s) à relire » de `kairo-scan` / `kairo-digest`).
Octets bruts (JSON) ; le gzip, demandé par `httpx` et `fetch`, divise le réel par 5 à 10.

| Poste | Avant (mesuré) | Après | Comment |
|---|---|---|---|
| Passe 3 du classement (`rerank.py`, lectures d'un compte) | 40 Mo par compte et par passe (propriétaire : 43 277 lectures) ; 6-8 passes/j ≈ **7-10 Go/mois** | quelques centaines de lignes par passe (offres changées + leurs groupes), **< 0,3 Go/mois** (estimé) | `kairo_rank_dirty` / `kairo_rank_seal` (233) : empreinte par lecture (ligne + groupe de doublons + kanban + version du classement + code) ; seules celles qui ont bougé sont relues et réécrites |
| Passe 2 (élection des doublons) | 6,5 Mo par passe, 3-7 passes/j ≈ 0,6-1,4 Go/mois | sautée quand rien de ce qu'elle lit n'a bougé (passe du résumé, saisons sans scan) : **-0,2 à -0,6 Go/mois** (estimé) | `kairo_cluster_digest` + `rank_state` (233) |
| Ingestion (`db._fetch_by`) | 21 Mo/j (7 064 annonces revues le 28/11) ; texte = 5,7 Ko sur 7,1 Ko par ligne | **-0,5 Go/mois** (texte remplacé par son md5) | `description_md5` (233) ; une ligne dont le texte n'a pas changé est écrite sans lui |
| Écritures du scraper (renvoi des lignes) | chaque ligne écrite revenait entière (texte compris) | **-0,05 à -0,15 Go/mois** (estimé) | `returning=minimal`, ou `id,dedupe_hash` seulement pour le catalogue ; sans migration, effet dès le déploiement |
| Sauvegarde | légère : **≈ 21 Mo** lus par nuit (mesuré le 05/12 ; 6 Mo estimés le 01/12) contre 111-205 Mo | incrémentale (3e passe, ci-dessous) | — |
| Garde-fou | seuils 60/80 | **50/80** | fait par la PR #217 (`egress-garde-v1`), pas ici |

**Total** : ≈ 8-11 Go/mois bruts en moins (≈ 1-2 Go/mois réels après gzip), le premier poste restant
(passe 3) divisé par plus de 30. **Qualité** : identique par construction, prouvée sur Postgres +
PostgREST locaux : après chacun de 10 changements (titre, note refaite, suivi/abandon d'une copie au
kanban, copie nouvelle, offre réservée, profil changé puis rétabli…), la passe incrémentale laisse
**zéro** écriture à une passe complète (`test_after_any_change_incremental_leaves_nothing_for_a_full_pass`).
**Vitesse** : la passe 3 du propriétaire (~20 s) tombe à quelques secondes (`kairo_rank_dirty` : 1,6-1,9 s
à chaud en prod pour 43 277 offres, sous le délai de 8 s).
**Sécurité de repli** : migration absente, délai dépassé ou base muette sur un raccourci → la passe
complète d'avant, avec une ligne au journal (testé). Premier passage après la 233 : une passe complète
par compte (rien n'est encore scellé), puis incrémental.

Non fait, mesuré trop petit ou trop risqué pour ce qu'il rapporte :
- **`dossier` hors de `shell_bundle`** (748 Ko des 1,36 Mo du propriétaire, dont `fields` 508 Ko et `page`
  194 Ko ; 7-12 navigations/j ≈ 0,2-0,3 Go/mois bruts, ≈ 0,03-0,05 réels) : `application_save` écrit
  `dossier = excluded.dossier`, une clé absente EFFACERAIT le dossier de la candidature. À faire avec une migration qui
  garde le dossier quand la clé manque, `shell_bundle` sans dossier, dossier lu à l'ouverture de la fiche.
- **`reseau_bundle.offers`** (364 Ko) : colonnes à resserrer d'après ce que le Réseau affiche (gain < 0,1 Go/mois).
- **Images (Storage)** : 7 fiches Veille, 63 captures d'entretien : négligeable ; URL signées plus longues =
  lien fuité valable plus longtemps (compromis de sécurité), pas fait.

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
| 4 | Sauvegarde nocturne (`pg_dump` de toute la base par le pooler) | 1 par nuit | **150-175 Mo** | 5-8 Mo + 175 Mo / 30 ≈ **11-14 Mo** | légère chaque nuit (catalogue réduit aux offres dont une table dépend), complète une fois par mois (`docs/BACKUP.md` § Complète, légère, incrémentale) |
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

- ~~**Classement incrémental**~~ : fait par egress-max (233), voir § egress-max.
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

## Garde-fou

### Ce qu'il fait

`scraper/quota_guard.py`, chaque jour, en dernière étape de `cron.py digest` (service Railway
`kairo-digest`, 08:15 UTC ; `always` : il tourne même quand le classement ou l'e-mail du jour ont
échoué, et surtout quand la base répond 402) :

1. **Estime** l'usage de l'**organisation** (le quota du plan gratuit est celui de l'organisation :
   tous ses projets sont lus, un seul au 01/12) : egress et ingestion de logs, depuis le début du
   cycle (du 13 au 13), d'après les journaux du projet (§ Estimation). Quota : celui du plan
   gratuit (5 Go, 1 Go ; plan lu par `GET /v1/organizations/{slug}`) ou `KAIRO_QUOTA_EGRESS_GB` /
   `KAIRO_QUOTA_LOGS_GB` s'ils sont posés ; un autre plan sans ces variables fait échouer le relevé.
2. Projette la fin du cycle : estimé + rythme × jours restants, le rythme étant le plus fort de la
   moyenne du cycle et de celle des 3 derniers jours complets (une montée de fin de cycle, comme fin
   novembre, ne se lisse pas). Avant 2 jours de cycle : estimé seul.
3. **Alerte à 50 % puis à 80 %**, estimé OU projeté (50 et non 60 : ce sont des estimations) : un
   e-mail « Kairo (ops) » à `KAIRO_ALERT_TO` (Resend, gabarit commun des e-mails techniques), **une
   fois par seuil, par mesure et par cycle**. Sujet « Quota Supabase (estimé) : … » ; l'e-mail dit
   que les chiffres sont estimés, donne les deux mesures (estimé, projection), l'état du mode sobre
   et un bouton vers la page d'usage de l'organisation.
4. **À 80 %** d'egress ou de logs : allume le **mode sobre** (`kairo_config.sober_mode`,
   `sober_since`). Il reste allumé jusqu'à la fin du cycle (pas de clignotement quand la projection
   redescend grâce à lui) et s'éteint au premier relevé d'un nouveau cycle sous 80 %.

Taille de la base et comptes actifs (MAU) ne sont plus relevés : aucune route v1 ne les donne
(`/analytics/endpoints/metrics`, Prometheus, répond 402 tant que la base est bloquée ; à essayer
après le 13/12). La base fait ≈ 0,17 Go sur 0,5 Go au 01/12.

État du relevé : `kairo_config.quota_guard` (cycle, seuils déjà annoncés, dernier relevé ; `days` :
les compteurs de chaque jour du cycle avec la part du jour lue ; `read_until` : la dernière minute lue ;
`routes` : le cumul du cycle par source ; `pooler` : les octets lus chaque nuit par la sauvegarde,
écrits par `nightly.sh` ; des nombres et des noms de routes seulement). **Chaque minute des journaux
est lue une seule fois** (depuis le 05/12) : un relevé lit `[read_until, maintenant − 5 min]`, coupé à
minuit, au plus les 23 h 50 que garde encore l'API ; ce qu'aucun relevé n'a lu (relevés manqués,
rétention dépassée) est extrapolé au rythme lu. Base injoignable (402) ou migration 232 absente :
l'état ne se lit pas ; le relevé lit **les dernières 24 h seulement** (avant le 05/12 : tout le cycle,
chaque matin — l'origine des 175,8 Go de « Log Query » de novembre, § Journaux), décide **sans état**
et redit chaque matin le plus haut seuil franchi de chaque mesure (un e-mail par jour au plus). Le
drapeau ne s'écrit pas ; l'e-mail le dit et demande de poser `KAIRO_SOBER_MODE=1` (§ Contrat). Avec
état, un seuil n'est noté « prévenu » qu'une fois l'e-mail parti (un envoi raté repart au relevé
suivant, la passe rougit).

**Par source** (compteur quotidien, 05/12) : la même requête groupe les journaux par route
(`rest:<table>`, `rpc:<fonction>`, `auth:<route>`, stockage…), rôle (celui du jeton) et client
(`X-Client-Info`, sinon l'agent HTTP coupé au premier « / »). Les services Railway se nomment
`kairo-<service>` (`db.client_label`, d'après `RAILWAY_SERVICE_NAME` ; `kairo-mac` sur le Mac) ; le
garde-fou lui-même, `kairo-quota-guard`. Les 40 sources les plus lourdes du cycle sont gardées dans
l'état (le reste en « autres »), les 5 premières vont au journal de la passe et à l'e-mail d'alerte
(« Sources les plus lourdes »). Les lire sans rien coûter :
`cd scraper && bwsr all -- uv run python quota_guard.py --report` (l'état seul, **aucune requête de
journaux**). Cet en-tête ajoute ≈ 20 octets par requête aux journaux (≈ 30 Mo/mois au volume de
novembre, ≈ 5 Mo après la 230) : le prix de savoir qui consomme.

Coût du relevé : 3 appels à l'API de gestion + 1 à 2 requêtes de journaux (la fenêtre non lue, coupée à
minuit) ; sans état, 2. Ces requêtes **comptent** dans le « Log Query » du projet (octets lus, 100 Go
par mois sur l'offre gratuite) : ≈ un jour de journaux relu par jour, ≈ 2-5 Go/mois au volume de
novembre, ≈ 0,3 après la 230. L'API des journaux accepte 10 requêtes par minute (`x-ratelimit-*`,
mesuré le 01/12) à ~4 s chacune. Plus 2 requêtes PostgREST (lecture + écriture d'une ligne).

### Source des chiffres (à savoir avant d'y toucher)

L'API de gestion **publique** (v1) n'a aucune route d'usage, d'egress ni de cycle de facturation
(OpenAPI `https://api.supabase.com/api/v1-json` relu le 01/12/2026 ; `/v1/organizations/{slug}/
entitlements` ne donne aucun quota d'egress). Les routes du tableau de bord (`/platform/
organizations/{slug}/usage`, `/usage/daily`) **refusent les jetons personnels (401, essai du
01/12)** : abandonnées. Le relevé lit donc les journaux :

| Route (v1, publique) | Sert à |
|---|---|
| `GET /v1/projects/{ref}` | slug de l'organisation (`organization_slug`, ou variable `SUPABASE_ORG_SLUG`) |
| `GET /v1/organizations/{slug}` | plan (`free`) |
| `GET /v1/organizations/{slug}/projects` | projets de l'organisation |
| `GET /v1/projects/{ref}/analytics/endpoints/logs?sql&iso_timestamp_start&iso_timestamp_end` | compteurs d'un jour (24 h au plus par requête) |

`logs.all` est retiré (410) ; `logs` prend du SQL ClickHouse sur une table unique `logs`
(`source`, `event_message`, `log_attributes`, une map). Tout le cycle du 13/11 y était encore
lisible le 01/12, bien que l'organisation annonce 1 jour de rétention. Requête par jour :
requêtes de la passerelle (`source = 'edge_logs'`), dont celles qui ont un
`response.headers.content_length` (et la somme de ces corps), dont les 402, et le texte brut de
tous les journaux (`length(event_message) + length(toString(log_attributes))`).

### Estimation (calibrée sur le cycle de novembre)

Ce que les journaux ne disent pas : la taille des grosses réponses (PostgREST les envoie en
morceaux, sans `content_length` : 85 203 réponses sur 1,67 M du 13 au 29/11 ; les autres sont
surtout les sondages des workers, « [] » de 2 octets), les en-têtes, et tout ce qui passe par le
pooler (`pg_dump` de la sauvegarde). D'où, par jour :

- **egress** = (réponses à taille connue + 402) × 500 o + corps connus + réponses sans taille ×
  24 000 o + pooler du jour ;
- **pooler** = ce que la sauvegarde de la nuit a mesuré (`quota_guard.pooler.<jour>`, écrit par
  `nightly.sh` depuis le 05/12, une fois la 232 appliquée), sinon `KAIRO_POOLER_EGRESS_MB_DAY`, sinon
  160 Mo/jour jusqu'au 30/11 (complète chaque nuit, RX Railway mesuré 111-205 Mo) et 17 Mo/jour
  depuis le 01/12 (estimé ; mesuré le 05/12 : ≈ 21 Mo par légère, ≈ 1-4 Mo par incrémentale) ;
- **logs** = texte brut des journaux × 0,46.

Calibration : du 13 au 29/11, le tableau de bord disait 5,55 Go d'egress et 2,17 Go de logs ; les
journaux donnent 1 586 882 réponses à taille connue (4,8 Mo de corps), 85 203 sans, 4,72 Go de
texte brut. 500 o d'en-têtes (0,79 Go) et 17 × 160 Mo de pooler (2,72 Go) laissent 2,04 Go pour
85 203 réponses, soit **≈ 24 Ko par réponse sans taille** ; 2,17 / 4,72 = **0,46**. Le test
`test_la_calibration_retombe_sur_le_tableau_de_bord_de_novembre` le vérifie. Essai réel du 01/12
(08:00 UTC passé) : 5,75 Go d'egress estimés (les 5,55 + les nuits du 30/11 et du 01/12),
2,20 Go de logs.

Limites, à connaître : un seul point de calibration ; la part en-têtes / grosses réponses / pooler
est un choix (une autre répartition donne le même total de novembre mais pas le même futur) ; une
grosse réponse vaut 24 Ko quelle que soit sa route. Sur le cycle du 13/12, l'egress estimé pèse
surtout les réponses sans taille : **à recalibrer** sur la page Usage vers le 20/12 (corriger
`UNSIZED_RESPONSE_BYTES`, `LOG_BYTES_PER_RAW_BYTE`, `POOLER_BYTES` dans `quota_guard.py`). Jusqu'au
13/12, la projection est pessimiste (elle prolonge le rythme de novembre, sauvegarde complète
comprise) : la base est de toute façon bloquée.

Un refus (401/403), une réponse de journaux inattendue (`{"error": …}`, colonne absente) ou une
limite de débit qui ne se lève pas fait échouer l'étape en le disant : la passe `digest` rougit,
l'e-mail d'échec nomme `quota_guard.py`, le journal Railway donne la raison. Essai : depuis
`scraper/`, `railway run --service kairo-digest -- uv run python quota_guard.py --dry-run` (les
variables du service, rien d'écrit ni d'envoyé).

### Mise en place (Cowork, après fusion)

1. **Migration 232** (`supabase/migrations/232_quota_guard.sql`, additive, testée en local :
   `scraper/tests/test_quota_guard_db.py`). À appliquer quand la base répondra de nouveau (13/12),
   AVANT de compter sur le drapeau. Sans elle, le relevé alerte quand même (sans dédoublonnage
   par cycle, tout le cycle relu chaque jour) et le dit dans son journal.
2. **Jeton** : `SUPABASE_ACCESS_TOKEN` (jeton personnel, Bitwarden projet `kairo`) est posé sur
   `kairo-digest` depuis le 01/12. Un jeton personnel ouvre TOUS les projets du compte en
   écriture : il ne va que sur ce service.
3. Optionnel : `SUPABASE_ORG_SLUG` sur `kairo-digest` (économise un appel ; l'organisation est
   celle du projet). Rien d'autre : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
   `KAIRO_ALERT_TO`, `KAIRO_OPS_FROM` y sont déjà.
4. Aucun service Railway à créer : l'étape part avec la passe `digest` dès la fusion (watch
   pattern `scraper/**`). Sans jeton, elle écrit « relevé désactivé » et sort verte.

### Contrat du mode sobre (pour les briefs A et B)

| Qui | Comment lire | Coût |
|---|---|---|
| Worker / script Python | `from sober import sober_mode` puis `sober_mode(client)` (`scraper/sober.py`) | une RPC au plus toutes les 30 min par processus |
| App (Vercel), MCP | RPC `kairo_sober_mode()` (booléen, exécutable par anon / authenticated / service_role) | à mettre en cache côté serveur (ex. 30 min), jamais à chaque requête |
| Ben / Cowork, à la main | variable `KAIRO_SOBER_MODE=1` (ou `0`) sur les services Railway et dans les LaunchAgents du Mac | — |

Ordre de `sober_mode()` : `KAIRO_SOBER_MODE` (`1`/`on`/`true`, `0`/`off`/`false` ; force, lisible
sans la base) → la base (mémoire de 30 min par processus) → base injoignable : une réponse 402
vaut sobre, sinon le dernier état lu (fichier `KAIRO_SOBER_CACHE`, défaut
`~/.cache/kairo/sober.json`), sinon faux. Ne lève jamais.

Ce que « sobre » veut dire est décidé par chaque brief, pas ici : par exemple espacer le
polling quand la file est vide, ne pas précharger, ne relire une liste que sur action. Règle
commune : jamais de fonctionnalité coupée en silence, jamais d'écriture perdue. Éteindre à la
main : `update public.kairo_config set sober_mode = false, sober_since = null where id = true;`
(le relevé ne le rallume que si une mesure est encore à 80 %).

### Si le seuil sonne

1. 50 % (estimé) : vérifier le chiffre réel et la ventilation sur la page Usage (egress REST /
   auth / storage / pooler) et comparer aux gains attendus des briefs A et B ; rien d'automatique.
2. 80 % : le mode sobre est allumé. Vérifier que les workers l'ont vu (journal Railway, LaunchAgents
   `com.ben.kairo-*`) ; si la base n'a pas pu l'écrire, poser `KAIRO_SOBER_MODE=1`.
3. Projection > 100 % malgré le mode sobre : couper ce qui n'est pas vital jusqu'au 13 (passes
   saison `kairo-season`, workers du Mac), dans cet ordre, et le noter dans `docs/CHANTIERS.md`.

## Logs

Cible : < 1 Go/mois d'ingestion (2,17 Go sur le cycle du 13/11, soit ~130 Mo/jour).

### D'où viennent les logs

Supabase ingère ses propres journaux : passerelle API (une entrée par requête HTTP, avec ses
métadonnées : de l'ordre de 2 à 3 Ko chacune, d'après 2,17 Go pour ~45 000 requêtes/jour sur
17 jours), Postgres, Auth, pooler (Supavisor), Storage. **L'app n'envoie aucun journal à Supabase** :
`lib/log.ts` écrit dans Vercel, les erreurs vont à Sentry (`docs/OBSERVABILITY.md`) ; aucune table de
journal applicatif en base.

| Source | Volume (24 h du 28/11) | Levier | Où |
|---|---|---|---|
| Polling des workers (`llm_job`, `copilot_run`, `apply_job_claim`) | ~41 000 req/jour, l'essentiel | attente sur la file au lieu du polling, pause quand vide | brief A |
| App (bundles, `kairo_has_access` à chaque requête) | quelques milliers | cache, moins d'appels par page | brief B |
| Sentinelle (compte abonné, horaire) | ~1 300 req/jour (estimation : ~55 requêtes Supabase par passage dont ~47 pour les écrans et la Wishlist) | écrans de l'abonné toutes les 4 h | ce brief, ci-dessous |
| Relevé du quota | 2 req/jour | — | ce brief |
| Postgres | faible (réglages par défaut, ci-dessous) | rien à couper | ce brief |

### Journaux : ce qui gonfle l'ingestion et la lecture (05/12)

**Ingestion (2,2 Go / 1 Go au 05/12).** Une entrée de passerelle par requête HTTP ; 83 % des requêtes
du 28/11 étaient le sondage des files par les workers (`llm_job`, `copilot_run`, `apply_job_claim`),
réglé à la source par la 230 et le réveil par la base (`KAIRO_LISTEN_DB_URL`, brief A) : rien ne change
avant le 13/12. Pendant le 402, l'échantillon du 05/12 (26 requêtes en 10 min) montre surtout
`auth:token · anon · node` : le rafraîchissement de session de l'app, refusé, retenté à chaque page ;
il s'arrête de lui-même quand la base rouvre. `copilot_run` a disparu (retrait du copilote, 03/12).

**Lecture (« Log Query » 175,8 Go / 100 Go).** Facturée aux octets que lisent les requêtes sur les
journaux. Presque tout vient du garde-fou : base en 402 et migration 232 absente, il n'avait pas
d'état et relisait **tout le cycle** chaque matin, avec une requête qui lisait le texte entier de
chaque entrée (`toString(log_attributes)`, `event_message`) : 20 à 23 requêtes par jour du 02 au
05/12 (1,70 M de requêtes de la passerelle relues le 02/12), plus les essais de mise au point du 01/12.
Corrigé à la source le 05/12 : chaque minute lue une fois (`read_until`), sans état les dernières 24 h
seulement, colonnes nommées et regroupées par source dans la base des journaux (§ Garde-fou) ;
≈ 2-5 Go/mois de lecture au volume de novembre, ≈ 0,3 après la 230. Les agents ne relancent pas de
requêtes de journaux en boucle (`docs/REGLES.md`). Rétention d'un jour depuis le 05/12 : une erreur
de lecture ne se rattrape pas, elle s'extrapole.

### Sentinelle : écrans de l'abonné toutes les 4 h

`pages` (8 écrans) et `wishlist` passent de chaque heure à une fois toutes les 4 h
(`SENTINELLE_APP_EVERY_H`, défaut 4 ; aux heures 1, 5, 9… UTC, jamais à l'heure d'un e-mail de
connexion). Comme les étapes e-mail, une étape en échec rejoue **une fois l'heure suivante** : une
panne d'écran est toujours dite en une heure (2 échecs de suite). Ce qui reste horaire, sans
données de compte ou presque : landing, Google, retours d'auth, paywall + Checkout.
Rien de perdu pour le débogage : la panne est vue au pire 4 h plus tard au lieu d'1 h, et
`SENTINELLE_APP_EVERY_H=1` rétablit l'ancien rythme sans redéploiement de code.

Gain estimé : 18 passages d'écrans de moins par jour × ~47 requêtes ≈ **850 requêtes/jour** ≈
**2 Mo/jour de logs** (~65 Mo/mois) ; et en egress, 18 × (8 écrans de données, estimé 0,5 à 1,5 Mo
par passage) ≈ **9 à 27 Mo/jour** (0,3 à 0,8 Go/mois). Estimations, pas des mesures : la prod
répond 402 ; à vérifier sur la page Usage (egress REST) au prochain cycle.

### Postgres : réglages de journalisation

Aucune migration ne touche aux réglages de journalisation, et il n'y a ni `pg_cron` ni `raise log`
dans le schéma (vérifié le 30/11/2026). Les défauts de la plateforme sont sobres
(supabase.com/docs/guides/database/postgres/postgres-log-config) : `log_statement = ddl`,
`log_min_duration_statement = -1` (éteint), `log_min_messages = warning`,
`log_connections = false`, `log_disconnections = false`, pgaudit non réglé. **Rien à changer**,
à condition qu'aucun réglage n'ait été posé à la main sur un rôle. À vérifier une fois la base
revenue (lecture seule) :

```sql
select name, setting, source from pg_settings
where name in ('log_statement', 'log_min_duration_statement', 'log_min_messages',
               'log_connections', 'log_disconnections', 'log_duration')
   or name like 'pgaudit.%' or name like 'auto_explain.%';
select rolname, rolconfig from pg_roles
where rolname in ('postgres', 'anon', 'authenticated', 'service_role', 'authenticator')
  and rolconfig is not null;
```

**Vérifié le 05/12/2026** (lecture seule, API de gestion, base en 402) : `log_statement = ddl`,
`log_min_duration_statement = -1`, `log_min_messages = warning`, `log_connections` / `log_disconnections`
/ `log_duration` éteints, `pgaudit.log = none`, `auto_explain.log_min_duration = 10 s` ; aucun réglage
de journalisation posé sur un rôle (seulement des délais et `search_path`). Rien à changer.

Si un `log_statement = all`, un `log_min_duration_statement = 0` ou un `pgaudit.log` apparaît :
`alter role <rôle> reset <réglage>;` (et `log_connections` : `supabase --experimental
postgres-config update --config log_connections=false`). Ne pas baisser `log_min_messages` sous
`warning` ni couper `log_min_error_statement = error` : ce sont les erreurs qui servent au débogage.
