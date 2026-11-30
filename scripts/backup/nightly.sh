#!/usr/bin/env bash
# Sauvegarde de la nuit hors de GitHub Actions — service cron Railway « kairo-backup »
# (scripts/backup/Dockerfile, docs/BACKUP.md, docs/CRONS.md), 02:40 UTC.
#
#   dump (dump.sh) → restauration d'essai dans un Postgres JETABLE lancé ici (verify.sh)
#   → chiffrement age (clé PUBLIQUE) → dépôt dans le bucket privé → purge au-delà de 14 jours.
#
# Complète une nuit par mois, légère les autres (docs/BACKUP.md § Complète et légère) : la
# complète relisait chaque nuit tout le catalogue (~150 Mo d'egress Supabase par nuit). Une nuit
# est complète s'il n'y a pas d'archive complète de moins de BACKUP_FULL_EVERY_DAYS jours (30) :
# une complète en échec est donc refaite dès la nuit suivante. BACKUP_MODE=full|light force.
#
# Une sauvegarde qui ne se restaure pas fait échouer la passe : sortie non nulle + alerte
# Resend. La purge ne tourne qu'après un dépôt réussi : des nuits en échec n'effacent jamais
# les archives d'avant. Rien ici ne peut DÉCHIFFRER une archive (la clé privée reste à Ben).
#
# Variables (docs/CRONS.md) :
#   SUPABASE_DB_URL        pooler en mode SESSION (port 5432), mot de passe inclus — jamais affichée
#   BACKUP_AGE_RECIPIENT   clé publique age (age1…)
#   BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY,
#   BACKUP_S3_REGION       bucket Railway « kairo-backups » (références de variables)
#   RESEND_API_KEY, KAIRO_ALERT_TO, KAIRO_OPS_FROM     alerte d'échec (sans elles : le journal)
#                          sur le gabarit commun des e-mails techniques (alert.json, généré par emails/)
# Répétition sans bucket : RCLONE_CONFIG_BACKUPS_TYPE=local et BACKUP_S3_BUCKET=<dossier>.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
FULL_EVERY_DAYS=${BACKUP_FULL_EVERY_DAYS:-30}
FULL_KEEP_DAYS=${BACKUP_FULL_KEEP_DAYS:-65}  # deux complètes au moins
PREFIX=kairo
PORT=${BACKUP_SCRATCH_PORT:-54329}  # Postgres jetable de la restauration d'essai

# esc <valeur> : prête pour une chaîne JSON (\ et "), puis pour le remplacement de sed (\, &
# et le délimiteur |). Par sed et non par ${v//…} : bash 5.2 lit & dans un remplacement.
esc() { printf '%s' "$1" | sed -e 's/[\\"]/\\&/g' -e 's/[\\&|]/\\&/g'; }

# alert <étape> : l'e-mail d'échec, corps tout fait (alert.json : objet, HTML et texte) où ne
# reste à poser que l'expéditeur, le destinataire et le nom de l'étape (un nom fixe de ce script).
alert() {
  echo "✗ étape « $1 »" >&2
  if [[ -z "${RESEND_API_KEY:-}" || -z "${KAIRO_ALERT_TO:-}" ]]; then
    echo "Pas de RESEND_API_KEY / KAIRO_ALERT_TO : échec dit dans le journal seulement." >&2
    return 0
  fi
  local code from=${KAIRO_OPS_FROM:-${KAIRO_ALERT_FROM:-Kairo (ops) <ops@kairocareer.app>}}
  code=$(sed -e "s|__FROM__|$(esc "$from")|" -e "s|__TO__|$(esc "$KAIRO_ALERT_TO")|" \
      -e "s|__STAGE__|$(esc "$1")|g" "$HERE/alert.json" \
    | curl -sS -o /dev/null -w '%{http_code}' https://api.resend.com/emails \
      -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" \
      --data-binary @-) || code=injoignable
  echo "Alerte d'échec : Resend $code" >&2
}

# within <secondes> <commande…> : la commande, arrêtée si elle dépasse son délai. Railway ne coupe
# jamais un cron et saute les suivants tant qu'il tourne : une connexion pendue bloquerait toutes
# les nuits d'après. Toute commande qui passe par le réseau y passe (les étapes locales ont leur
# propre fin : `pg_ctl -w` attend 60 s au plus). Sortie 124 = délai dépassé. (Sur le Mac, sans
# coreutils : pas de délai.)
within() {
  local limit=$1; shift
  if command -v timeout >/dev/null; then timeout --kill-after=10 "$limit" "$@"; else "$@"; fi
}
export PGCONNECT_TIMEOUT=30

STAGE="réglages"
WORK=$(mktemp -d)
cleanup() {
  if [[ -f "$WORK/pg/postmaster.pid" ]]; then pg_ctl -D "$WORK/pg" -m immediate -w stop >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
}
trap 'status=$?; (( status == 0 )) || alert "$STAGE"; cleanup; exit $status' EXIT
# Processus 1 du conteneur : sans piège, bash ignorerait le SIGTERM de Railway (arrêt du service).
trap 'exit 143' TERM INT

# Tests explicites, pas `: "${X:?}"` : bash en sortirait avec un statut que le piège lit comme 0.
[[ -n "${SUPABASE_DB_URL:-}" ]] || { echo "✗ SUPABASE_DB_URL absente (docs/CRONS.md)" >&2; exit 1; }
[[ "${BACKUP_AGE_RECIPIENT:-}" == age1* ]] || { echo "✗ BACKUP_AGE_RECIPIENT absente ou invalide" >&2; exit 1; }
[[ -n "${BACKUP_S3_BUCKET:-}" ]] || { echo "✗ BACKUP_S3_BUCKET absente (bucket Railway, docs/CRONS.md)" >&2; exit 1; }

# Destination rclone « backups: », décrite par l'environnement (aucun fichier de config).
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_BACKUPS_TYPE=${RCLONE_CONFIG_BACKUPS_TYPE:-s3}
if [[ "$RCLONE_CONFIG_BACKUPS_TYPE" == s3 ]]; then
  for var in BACKUP_S3_ENDPOINT BACKUP_S3_ACCESS_KEY_ID BACKUP_S3_SECRET_ACCESS_KEY; do
    [[ -n "${!var:-}" ]] || { echo "✗ $var absente (références au bucket, docs/CRONS.md)" >&2; exit 1; }
  done
  export RCLONE_CONFIG_BACKUPS_PROVIDER=Other
  export RCLONE_CONFIG_BACKUPS_ENDPOINT=$BACKUP_S3_ENDPOINT
  export RCLONE_CONFIG_BACKUPS_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY_ID
  export RCLONE_CONFIG_BACKUPS_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_ACCESS_KEY
  export RCLONE_CONFIG_BACKUPS_REGION=${BACKUP_S3_REGION:-auto}
  # Les buckets Railway récents sont en « virtual-hosted » ; un ancien bucket peut demander
  # le style « path » (onglet Credentials du bucket) : BACKUP_S3_PATH_STYLE=true.
  export RCLONE_CONFIG_BACKUPS_FORCE_PATH_STYLE=${BACKUP_S3_PATH_STYLE:-false}
  export RCLONE_CONFIG_BACKUPS_NO_CHECK_BUCKET=true
fi
DEST="backups:$BACKUP_S3_BUCKET/$PREFIX"

STAGE="choix complète ou légère"
MODE=${BACKUP_MODE:-}
if [[ -z "$MODE" ]]; then
  # Liste illisible (bucket injoignable) : complète, le choix sûr.
  recent=$(within 60 rclone lsf "$DEST" --include 'kairo-backup-*.tar.age' --max-age "${FULL_EVERY_DAYS}d" 2>/dev/null || true)
  if [[ -n "$recent" ]]; then MODE=light; else MODE=full; fi
fi
echo "▶ sauvegarde $MODE"

STAGE="dump"
BACKUP_MODE=$MODE within 600 "$HERE/dump.sh" "$WORK/backup"

STAGE="restauration d'essai"
# Postgres jetable, dans le conteneur : rien d'écouté hors de 127.0.0.1, détruit à la sortie.
initdb -D "$WORK/pg" -U postgres --auth=trust >/dev/null
pg_ctl -D "$WORK/pg" -o "-p $PORT -c listen_addresses=127.0.0.1 -k $WORK" -l "$WORK/pg.log" -w start >/dev/null
VERIFY_DB_URL="postgresql://postgres@127.0.0.1:$PORT/postgres" within 600 "$HERE/verify.sh" "$WORK/backup"
pg_ctl -D "$WORK/pg" -m fast -w stop >/dev/null

STAGE="chiffrement"
# Les complètes gardent leur nom d'avant (kairo-backup-*) ; les légères s'en distinguent.
if [[ "$MODE" == full ]]; then kind=backup; else kind=light; fi
name="kairo-$kind-$(date -u +%Y%m%d-%H%M).tar.age"
tar -C "$WORK/backup" -cf - . | age -r "$BACKUP_AGE_RECIPIENT" -o "$WORK/$name"
rm -rf "$WORK/backup"
size=$(du -h "$WORK/$name" | cut -f1)

STAGE="dépôt dans le bucket"
within 300 rclone copyto "$WORK/$name" "$DEST/$name"
[[ "$(within 60 rclone lsf "$DEST/$name")" == "$name" ]] || { echo "✗ archive absente du bucket après dépôt" >&2; exit 1; }

STAGE="purge"
within 120 rclone delete "$DEST" --min-age "${KEEP_DAYS}d" --include 'kairo-light-*.tar.age'
# Une complète n'est effacée que s'il en reste une plus récente dans la fenêtre : jamais la dernière.
if [[ -n "$(within 60 rclone lsf "$DEST" --include 'kairo-backup-*.tar.age' --max-age "${FULL_KEEP_DAYS}d")" ]]; then
  within 120 rclone delete "$DEST" --min-age "${FULL_KEEP_DAYS}d" --include 'kairo-backup-*.tar.age'
fi
kept=$(within 60 rclone lsf "$DEST" --include 'kairo-{backup,light}-*.tar.age' | wc -l | tr -d ' ')

STAGE="fin"
echo "✅ sauvegarde $MODE $name ($size), restauration d'essai conforme au manifeste ; $kept archive(s) gardée(s) (légères ${KEEP_DAYS} jours, complètes ${FULL_KEEP_DAYS})"
