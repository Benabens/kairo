# Sauvegardes de la base

Supabase est sur l'offre gratuite : **aucune sauvegarde gérée**, et un projet inactif est mis en pause. Les sauvegardes sont faites par GitHub Actions.

## Ce qui tourne chaque nuit

`.github/workflows/backup.yml`, 02:40 UTC (lancement manuel possible) :

1. **Dump** (`scripts/backup/dump.sh`) : les comptes (`auth.users`, `auth.identities`) et les schémas `public` + `reseau`, dans un seul instantané, avec un manifeste du nombre de lignes par table.
2. **Restauration d'essai** (`scripts/backup/verify.sh`) : le dump est rechargé dans un Postgres jetable du runner et chaque table est comparée au manifeste. Un écart fait échouer le run.
3. **Chiffrement** avec `age` (clé publique), puis dépôt en artefact du run, **gardé 14 jours**.

Le runner ne détient que la clé publique : même avec un accès au dépôt et à ses secrets, une sauvegarde ne se déchiffre pas sans la clé privée de Ben.

Un run rouge = e-mail de GitHub, plus une alerte Resend si `RESEND_API_KEY` est posée.

| | |
|---|---|
| Perte maximale de données | 24 h (une sauvegarde par nuit) |
| Rétention | 14 jours |
| Taille | base de 72 Mo le 06/10/2026, archive de l'ordre de 15 Mo ; 14 archives tiennent dans les 500 Mo d'artefacts de l'offre gratuite GitHub |
| Non couvert | les fichiers de Supabase Storage (aucun aujourd'hui ; à ajouter avec les captures de Candidater) et la configuration du projet (Auth, SMTP : `docs/DOMAIN.md`, `docs/EMAIL.md`) |

## Mise en place (Ben, une fois)

1. **Clé de chiffrement**, sur le Mac :
   ```bash
   brew install age
   age-keygen -o ~/kairo-backup.key
   ```
   La commande affiche `Public key: age1…`. Ranger le contenu de `~/kairo-backup.key` dans `Comptes & accès (sensible)` du vault **et** dans un second endroit hors du Mac. Sans ce fichier, aucune sauvegarde n'est lisible.
2. `gh variable set BACKUP_AGE_RECIPIENT --body "age1…"` (la clé publique).
3. **URL de la base** : Supabase → Connect → *Session pooler* (port 5432). Le runner GitHub n'a pas d'IPv6, la connexion directe ne répond pas. Forme : `postgresql://postgres.ealoldcwufvzytyhonpi:<mot de passe>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`.
   `gh secret set SUPABASE_DB_URL` puis coller l'URL.
4. Lancer le workflow à la main (`gh workflow run backup.yml`) et vérifier qu'il est vert.

## Restaurer

### Lire une sauvegarde

```bash
gh run download <id du run> --dir /tmp/kairo-restore      # ou depuis la page du run
mkdir /tmp/kairo-restore/clair
age -d -i ~/kairo-backup.key /tmp/kairo-restore/*/kairo-backup-*.tar.age | tar -x -C /tmp/kairo-restore/clair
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
- **Pas encore éprouvé : le premier run réel** contre la base de production (il lui faut le secret de l'étape 3). Deux points ne se vérifient que là : la connexion par le pooler avec un instantané exporté, et le rechargement du vrai `auth.users` de Supabase (plus de colonnes que la table d'essai locale). Tant que ce run n'est pas vert, **il n'y a pas de sauvegarde**.
- Une restauration réelle complète dans un second projet Supabase est à faire une fois avant l'ouverture, puis à chaque changement de structure important.
