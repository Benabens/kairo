# Sauvegardes de la base

Supabase est sur l'offre gratuite : **aucune sauvegarde gérée**, et un projet inactif est mis en pause. Les sauvegardes sont faites par un service cron Railway (avant : GitHub Actions, à l'arrêt faute de minutes depuis le 19/10/2026). Mise en place du service : `docs/CRONS.md`.

## Ce qui tourne chaque nuit

Service `kairo-backup` (projet Railway `kairo`), 02:40 UTC, `scripts/backup/nightly.sh` dans l'image `scripts/backup/Dockerfile` (Postgres 17 officiel) :

1. **Dump** (`scripts/backup/dump.sh`) : les comptes (`auth.users`, `auth.identities`) et les schémas `public` + `reseau`, dans un seul instantané, avec un manifeste du nombre de lignes par table.
2. **Restauration d'essai** (`scripts/backup/verify.sh`) : le dump est rechargé dans un Postgres jetable lancé dans le conteneur et chaque table est comparée au manifeste. Un écart fait échouer la passe.
3. **Chiffrement** avec `age` (clé publique), puis dépôt dans le bucket Railway privé **`kairo-backups`** (préfixe `kairo/`), **légères et incrémentales gardées 21 jours, complètes 65 jours** (§ Complète, légère, incrémentale) : la purge suit chaque dépôt réussi, jamais une nuit en échec. Pourquoi ce bucket et pas Supabase Storage : `docs/CRONS.md` § Le bucket.

Une nuit incrémentale (le cas courant depuis le 05/12/2026) remplace les étapes 1-2 par `scripts/backup/incr.sh` : seulement ce qui a changé depuis la nuit d'avant, contrôlé par les clés de la chaîne (§ Incrémentales).

## Complète, légère, incrémentale

Depuis le 30/11/2026 (chantier egress, `docs/egress.md`) : lire toute la base chaque nuit coûtait ~150-175 Mo d'egress Supabase par nuit (le pooler compte), soit l'essentiel du quota de 5 Go par mois. Le catalogue partagé (`opportunity` 122 Mo, `opportunity_user` 29 Mo) se reconstruit par le scraper ; les données des comptes, non.

- **Complète** (`kairo-backup-<date>.tar.age`, `BACKUP_MODE=full`) : toute la base, comme avant. Une nuit l'écrit dès qu'aucune complète de moins de `BACKUP_FULL_EVERY_DAYS` jours (30) n'est dans le bucket (bucket illisible = complète). Gardée `BACKUP_FULL_KEEP_DAYS` jours (65), et la plus récente n'est jamais effacée.
- **Légère** (`kairo-light-<date>.tar.age`, `BACKUP_MODE=light`) : tout, sauf le catalogue, réduit aux offres dont une autre table dépend (clés étrangères vers `opportunity`, lues dans `pg_constraint`) ou ajoutées par un compte (`added_by`), avec leurs lectures. Fichiers `catalogue-*.copy` + `.columns` dans l'archive, `mode=light` dans `meta.txt`. ~5-8 Mo lus par nuit.
- `BACKUP_MODE=full|light` sur le service force le mode (le secours manuel `backup.yml` reste en complète).
- **Restaurer une légère** : `restore.sh <légère> --confirm <hôte> --catalogue <dossier de la dernière complète déchiffrée>` recharge d'abord le catalogue de la complète, puis la légère par-dessus (ses offres remplacent celles de même id / url / empreinte). Sans `--catalogue`, le catalogue ne contient que les offres gardées (le scraper reconstruit le reste en une passe). La restauration d'essai (`verify.sh`) charge la légère seule, clés étrangères comprises.
- Tests : `scraper/tests/test_backup_light_db.py` (Postgres local : contenu, restauration d'essai, reprise complète + légère, nuit complète puis incrémentale avec rclone local).

### Incrémentales

Depuis le 05/12/2026 (chantier egress, 3e passe) : la légère relisait encore ≈ 21 Mo par nuit (mesuré sur le réseau Railway, nuit du 05/12 : comptes 1,3 Mo, données 7,6 Mo, catalogue gardé 12,4 Mo), alors que ≈ 6 % des offres et des lectures changent par jour (`pg_stat_user_tables` sur 159 jours : 2 800 mises à jour par jour sur 43 000 offres ; tout le reste < 0,3 Mo par jour).

- **Une chaîne** = une base (complète ou légère) puis au plus `BACKUP_CHAIN_MAX` incrémentales (6), une par nuit ; ensuite une légère recommence une chaîne. La complète mensuelle reste (`BACKUP_FULL_EVERY_DAYS`).
- **Incrémentale** (`kairo-incr-<date>.tar.age`, `scripts/backup/incr.sh`) : dans un seul instantané, les lignes qu'une transaction a écrites depuis l'instantané de la nuit d'avant (`xmin` au moins aussi récent que son xmin : un sur-ensemble sûr), celles dont la clé n'était pas suivie (une offre ancienne qui devient référencée), et les **effacements** : les empreintes de clé de la nuit d'avant qui n'existent plus. Même périmètre que la légère (`scope.sql`), même liste de tables (`plan.sql` : `public`, `reseau`, `auth.users`, `auth.identities`, toutes avec une clé primaire).
- **État de la chaîne** (`state/<archive>.keys.gz` + `.meta`, en clair dans le bucket) : les empreintes (16 hexadécimaux de md5) des clés primaires suivies et le xmin de l'instantané, rien d'autre ; aucune donnée. Il est **envoyé** à la base chaque nuit (de l'ingress, gratuit) pour trouver les effacements. Après une complète ou une légère, il est calculé sur la restauration d'essai (`verify.sh`, `VERIFY_KEYS_OUT`) ; après une incrémentale, c'est (clés d'avant ∩ base) ∪ lignes écrites, et son nombre de clés doit égaler le manifeste, table par table, sinon l'incrémentale est refusée.
- **Chaîne à recommencer** (relecture du 05/12) : `incr.sh` refuse ce qu'il ne saurait pas rejouer juste, et la nuit fait une légère : **autre base** que celle de la chaîne (identifiant du cluster, `pg_control_system()` : reprise, nouveau projet) ; **frontière hors de cette base** (numéro de transaction plus loin que le prochain : retour dans le temps, PITR ; la frontière est gardée en 64 bits) ; **tables ou colonnes changées** depuis la base de la chaîne (empreinte `_schema` de `plan.sql` : une migration ; la reprise rejoue sur la structure de la base) ; **table sans clé primaire** (les complètes et les légères continuent, sans état). Une chaîne couvre aussi au plus `BACKUP_CHAIN_MAX + 1` jours, nuits manquées comprises : une base plus vieille → légère, sinon la purge (21 jours) effacerait une base encore nécessaire.
- **Repli** : état absent, illisible, de taille différente de son `.meta`, chaîne pleine, base trop vieille, ou incrémentale refusée → légère la même nuit, jamais un échec. L'état est déposé après l'archive (une archive sans état force seulement une légère la nuit suivante).
- **Octets lus** : `nightly.sh` mesure ce que le conteneur reçoit pendant le dump (`/proc/net/dev`) et l'écrit dans `kairo_config.quota_guard.pooler.<jour>` : le garde-fou de quota (`scraper/quota_guard.py`) le compte, le pooler n'apparaît pas dans les journaux Supabase. Sans la colonne (migration 232 non appliquée), rien n'est écrit et la nuit continue.
- **Restaurer** : `restore.sh <base> --confirm <hôte> [--catalogue <complète>] --incr <incr 1> <incr 2> …` charge la base, puis chaque incrémentale dans l'ordre (rôle `replica` : effacements par empreinte, ancienne version des lignes écrites — et une offre de même empreinte, ou de même adresse **au catalogue seulement** : deux comptes peuvent ajouter la même annonce à la main —, lignes écrites avec leurs identifiants générés, `overriding system value`, séquences). Chaque maillon est vérifié (`prev` de l'une = `name` de la précédente, sinon refus avant toute écriture), et le contrôle final compare chaque table au manifeste de la dernière incrémentale (le catalogue : sur son périmètre). Un état de chaîne abîmé ferait manquer des effacements : la reprise le refuse par ces comptes, jamais une base fausse en silence, et l'état de la nuit suivante est de nouveau exact.
- Ordre de téléchargement pour une date : la dernière base avant elle (`state/<incr>.meta` donne `base=`), puis ses incrémentales jusqu'à la date. `meta.txt` de chaque archive : `name`, `prev`, `base`, `since`, `boundary`, `cluster`, `schema` (incrémentales), `migration` (la dernière migration appliquée : la structure à donner à la cible).
- Limite connue (comme la légère, depuis #213) : sur une base légère, les offres du catalogue hors périmètre effacées depuis la dernière complète (doublons fusionnés, offres retirées) reviennent à la reprise ; le scraper les retire à sa passe suivante.
- Tests : `scraper/tests/test_backup_incr_db.py` (complète + 2 incrémentales → chaque table identique ligne à ligne, séquences comprises, une table à identifiant `generated always` et une offre privée à l'adresse d'une offre du catalogue comprises ; chaîne refusée pour autre base, frontière venue d'ailleurs, structure changée ; légère + catalogue de la complète + 2 incrémentales ; état abîmé refusé à la reprise et réparé ; chaîne rompue refusée ; nuits complète → incr → incr → légère (chaîne pleine) → incr → légère (état perdu), puis reprise depuis le bucket chiffré).

Le service ne détient que la clé publique : même avec un accès à Railway, une sauvegarde ne se déchiffre pas sans la clé privée de Ben.

Une passe rouge = alerte Resend « la sauvegarde de la nuit a échoué » (`RESEND_API_KEY`, `KAIRO_ALERT_TO`). Chaque commande qui passe par le réseau a un délai (`within`) : Railway ne coupe jamais un cron, une connexion pendue bloquerait les nuits suivantes.

Secours manuel : `gh workflow run backup.yml` fait la même sauvegarde sur GitHub Actions et la garde en artefact du run (14 jours), pas dans le bucket.

| | |
|---|---|
| Perte maximale de données | 24 h pour les comptes et tout ce qu'ils ont écrit ; jusqu'à 30 j pour le catalogue partagé et ses enrichissements (repris de la dernière complète, le scraper le reremplit) |
| Rétention | légères et incrémentales 21 jours (14 + une chaîne : tout point des 14 derniers jours garde sa base), complètes 65 jours (au moins une gardée) |
| Taille | complète : archive de 58 Mo et ~150 Mo lus dans la base (mesuré le 29-30/11/2026) ; légère : ≈ 21 Mo lus, archive de 14 Mo (05/12) ; incrémentale : ≈ 1-4 Mo lus (estimé d'après `pg_stat_user_tables`, mesuré à la première nuit : journal `kairo-backup`, ligne « octets lus sur le pooler ») ; bucket : 3 complètes + ~4 légères + ~17 incrémentales, moins de 0,3 Go (0,015 $ / Go / mois) |
| Non couvert | les fichiers de Supabase Storage (buckets des CV et des entretiens : pas sauvegardés) et la configuration du projet (Auth, SMTP : `docs/DOMAIN.md`, `docs/EMAIL.md`) |

## Mise en place (Ben, une fois)

1. **Clé de chiffrement**, sur le Mac :
   ```bash
   brew install age
   age-keygen -o ~/kairo-backup.key
   ```
   La commande affiche `Public key: age1…`. Ranger le contenu de `~/kairo-backup.key` dans `Comptes & accès (sensible)` du vault **et** dans un second endroit hors du Mac. Sans ce fichier, aucune sauvegarde n'est lisible.
2. La clé publique dans la variable `BACKUP_AGE_RECIPIENT` du service `kairo-backup` (et `gh variable set BACKUP_AGE_RECIPIENT --body "age1…"` pour le secours manuel).
3. **URL de la base** : Supabase → Connect → *Session pooler* (port 5432). Railway et le runner GitHub n'ont pas d'IPv6 sortant, la connexion directe ne répond pas. Forme : `postgresql://postgres.ealoldcwufvzytyhonpi:<mot de passe>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`.
   À coller dans la variable `SUPABASE_DB_URL` du service `kairo-backup` (et `gh secret set SUPABASE_DB_URL` pour le secours manuel).
4. Lancer la passe hors horaire (`railway cron run --service kairo-backup --yes`), puis `railway cron list --service kairo-backup` : `EXITED` attendu, une archive dans le bucket.

## Restaurer

### Lire une sauvegarde

Télécharger l'archive : dashboard Railway → projet `kairo` → bucket `kairo-backups` → *Files* →
`kairo/kairo-backup-<date>.tar.age` (ou, pour une archive du secours manuel :
`gh run download <id du run> --dir /tmp/kairo-restore`).

```bash
mkdir -p /tmp/kairo-restore/clair
age -d -i ~/kairo-backup.key ~/Downloads/kairo-backup-<date>.tar.age | tar -x -C /tmp/kairo-restore/clair
cat /tmp/kairo-restore/clair/meta.txt /tmp/kairo-restore/clair/manifest.tsv
```

### Répétition sur le Mac (sans toucher à rien)

```bash
cd scraper && tests/pg/embedded.sh up
VERIFY_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres ../scripts/backup/verify.sh /tmp/kairo-restore/clair
```

Une chaîne (base + incrémentales) se répète de même sur une base locale migrée et vide : `RESTORE_DB_URL=postgresql://postgres@127.0.0.1:54329/<base vide> scripts/backup/restore.sh <base> --confirm 127.0.0.1 --incr <incr 1> <incr 2>` (§ Incrémentales).

### Reprise après sinistre (base perdue ou corrompue)

1. Créer un projet Supabase vide (même région `eu-west-1`), ou repartir du projet vidé.
2. Appliquer les migrations `supabase/migrations/001 → N` dans l'ordre : structure, politiques, droits, déclencheurs.
3. Charger les données :
   ```bash
   RESTORE_DB_URL='postgresql://…' scripts/backup/restore.sh /tmp/kairo-restore/clair --confirm <hôte de la base>
   ```
   Le script refuse une cible qui a déjà un compte, charge les comptes puis les données, et compare chaque table au manifeste. Pour la date d'une incrémentale : la base de sa chaîne, puis `--incr` et ses incrémentales dans l'ordre (§ Incrémentales).
4. Si le projet a changé : nouvelles `NEXT_PUBLIC_SUPABASE_URL` / clé anon dans `app/.env.local`, secrets GitHub `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`, réglages Auth (`docs/DOMAIN.md` § 4, `docs/EMAIL.md`), fournisseur Google, puis `./deploy.sh`.
5. Les sessions ouvertes sont perdues : chacun se reconnecte. Les comptes, eux, gardent leur identifiant, donc toutes leurs données se rattachent.

## Ce qui a été éprouvé, et ce qui ne l'a pas été

- Éprouvé le 06/10/2026 sur un Postgres 17 local : dump, restauration d'essai (24 tables conformes), détection d'un écart, refus d'une cible Supabase par `verify.sh`, reprise complète par `restore.sh` sur une base construite par les migrations, refus d'un second passage, aller-retour de chiffrement `age`.
- Éprouvé le 20/10/2026 sur le Mac, `nightly.sh` de bout en bout (Postgres local en source, destination rclone locale à la place du bucket) : restauration d'essai conforme, archive déchiffrée, purge des seules archives de plus de 14 jours, échec du dump → sortie 1 et alerte, aucune archive purgée. **Pas encore éprouvé : le premier run du service Railway** (image, bucket, pooler depuis Railway) — c'est l'étape 4 de `docs/CRONS.md`.
- Éprouvé en prod sur GitHub Actions du 12 au 19/10/2026 (runs verts chaque nuit) : connexion par le pooler avec un instantané exporté, rechargement du vrai `auth.users` de Supabase. Tant que le premier run Railway n'est pas vert, aucune sauvegarde automatique ne tourne (dernière verte sur GitHub : 19/10).
- Éprouvé le 05/12/2026 sur le Mac (Postgres 17 local, `test_backup_incr_db.py`) : chaînes complète + incrémentales et légère + incrémentales restaurées à l'identique, nuits enchaînées par `nightly.sh` avec rclone local. **Pas encore éprouvé : la première incrémentale sur Railway** (la première nuit après le déploiement fait une légère, faute d'état ; la suivante, une incrémentale).
- Une restauration réelle complète dans un second projet Supabase est à faire une fois avant l'ouverture, puis à chaque changement de structure important.
