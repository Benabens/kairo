# Sauvegardes de la base

Supabase est sur l'offre gratuite : **aucune sauvegarde gérée**, et un projet inactif est mis en pause. Les sauvegardes sont faites par un service cron Railway (avant : GitHub Actions, à l'arrêt faute de minutes depuis le 19/10/2026). Mise en place du service : `docs/CRONS.md`.

## Ce qui tourne chaque nuit

Service `kairo-backup` (projet Railway `kairo`), 02:40 UTC, `scripts/backup/nightly.sh` dans l'image `scripts/backup/Dockerfile` (Postgres 17 officiel) :

1. **Dump** (`scripts/backup/dump.sh`) : les comptes (`auth.users`, `auth.identities`) et les schémas `public` + `reseau`, dans un seul instantané, avec un manifeste du nombre de lignes par table.
2. **Restauration d'essai** (`scripts/backup/verify.sh`) : le dump est rechargé dans un Postgres jetable lancé dans le conteneur et chaque table est comparée au manifeste. Un écart fait échouer la passe.
3. **Chiffrement** avec `age` (clé publique), puis dépôt dans le bucket Railway privé **`kairo-backups`** (préfixe `kairo/`), **légères gardées 14 jours, complètes 65 jours** (§ Complète et légère) : la purge suit chaque dépôt réussi, jamais une nuit en échec. Pourquoi ce bucket et pas Supabase Storage : `docs/CRONS.md` § Le bucket.

## Complète et légère

Depuis le 30/11/2026 (chantier egress, `docs/egress.md`) : lire toute la base chaque nuit coûtait ~150-175 Mo d'egress Supabase par nuit (le pooler compte), soit l'essentiel du quota de 5 Go par mois. Le catalogue partagé (`opportunity` 122 Mo, `opportunity_user` 29 Mo) se reconstruit par le scraper ; les données des comptes, non.

- **Complète** (`kairo-backup-<date>.tar.age`, `BACKUP_MODE=full`) : toute la base, comme avant. Une nuit l'écrit dès qu'aucune complète de moins de `BACKUP_FULL_EVERY_DAYS` jours (30) n'est dans le bucket (bucket illisible = complète). Gardée `BACKUP_FULL_KEEP_DAYS` jours (65), et la plus récente n'est jamais effacée.
- **Légère** (`kairo-light-<date>.tar.age`, `BACKUP_MODE=light`) : tout, sauf le catalogue, réduit aux offres dont une autre table dépend (clés étrangères vers `opportunity`, lues dans `pg_constraint`) ou ajoutées par un compte (`added_by`), avec leurs lectures. Fichiers `catalogue-*.copy` + `.columns` dans l'archive, `mode=light` dans `meta.txt`. ~5-8 Mo lus par nuit.
- `BACKUP_MODE=full|light` sur le service force le mode (le secours manuel `backup.yml` reste en complète).
- **Restaurer une légère** : `restore.sh <légère> --confirm <hôte> --catalogue <dossier de la dernière complète déchiffrée>` recharge d'abord le catalogue de la complète, puis la légère par-dessus (ses offres remplacent celles de même id / url / empreinte). Sans `--catalogue`, le catalogue ne contient que les offres gardées (le scraper reconstruit le reste en une passe). La restauration d'essai (`verify.sh`) charge la légère seule, clés étrangères comprises.
- Tests : `scraper/tests/test_backup_light_db.py` (Postgres local : contenu, restauration d'essai, reprise complète + légère, nuit complète puis légère avec rclone local).

Le service ne détient que la clé publique : même avec un accès à Railway, une sauvegarde ne se déchiffre pas sans la clé privée de Ben.

Une passe rouge = alerte Resend « la sauvegarde de la nuit a échoué » (`RESEND_API_KEY`, `KAIRO_ALERT_TO`). Chaque commande qui passe par le réseau a un délai (`within`) : Railway ne coupe jamais un cron, une connexion pendue bloquerait les nuits suivantes.

Secours manuel : `gh workflow run backup.yml` fait la même sauvegarde sur GitHub Actions et la garde en artefact du run (14 jours), pas dans le bucket.

| | |
|---|---|
| Perte maximale de données | 24 h pour les comptes et tout ce qu'ils ont écrit ; jusqu'à 30 j pour le catalogue partagé et ses enrichissements (repris de la dernière complète, le scraper le reremplit) |
| Rétention | légères 14 jours, complètes 65 jours (au moins une gardée) |
| Taille | complète : archive de 58 Mo et ~150 Mo lus dans la base par nuit (mesuré le 29-30/11/2026) ; légère : à mesurer à la première nuit ; bucket : 3 complètes + 14 légères, moins de 0,3 Go (0,015 $ / Go / mois) |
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

### Reprise après sinistre (base perdue ou corrompue)

1. Créer un projet Supabase vide (même région `eu-west-1`), ou repartir du projet vidé.
2. Appliquer les migrations `supabase/migrations/001 → N` dans l'ordre : structure, politiques, droits, déclencheurs.
3. Charger les données :
   ```bash
   RESTORE_DB_URL='postgresql://…' scripts/backup/restore.sh /tmp/kairo-restore/clair --confirm <hôte de la base>
   ```
   Le script refuse une cible qui a déjà un compte, charge les comptes puis les données, et compare chaque table au manifeste.
4. Si le projet a changé : nouvelles `NEXT_PUBLIC_SUPABASE_URL` / clé anon dans `app/.env.local`, secrets GitHub `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`, réglages Auth (`docs/DOMAIN.md` § 4, `docs/EMAIL.md`), fournisseur Google, puis `./deploy.sh`.
5. Les sessions ouvertes sont perdues : chacun se reconnecte. Les comptes, eux, gardent leur identifiant, donc toutes leurs données se rattachent.

## Ce qui a été éprouvé, et ce qui ne l'a pas été

- Éprouvé le 06/10/2026 sur un Postgres 17 local : dump, restauration d'essai (24 tables conformes), détection d'un écart, refus d'une cible Supabase par `verify.sh`, reprise complète par `restore.sh` sur une base construite par les migrations, refus d'un second passage, aller-retour de chiffrement `age`.
- Éprouvé le 20/10/2026 sur le Mac, `nightly.sh` de bout en bout (Postgres local en source, destination rclone locale à la place du bucket) : restauration d'essai conforme, archive déchiffrée, purge des seules archives de plus de 14 jours, échec du dump → sortie 1 et alerte, aucune archive purgée. **Pas encore éprouvé : le premier run du service Railway** (image, bucket, pooler depuis Railway) — c'est l'étape 4 de `docs/CRONS.md`.
- Éprouvé en prod sur GitHub Actions du 12 au 19/10/2026 (runs verts chaque nuit) : connexion par le pooler avec un instantané exporté, rechargement du vrai `auth.users` de Supabase. Tant que le premier run Railway n'est pas vert, aucune sauvegarde automatique ne tourne (dernière verte sur GitHub : 19/10).
- Une restauration réelle complète dans un second projet Supabase est à faire une fois avant l'ouverture, puis à chaque changement de structure important.
