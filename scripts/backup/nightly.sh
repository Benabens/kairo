#!/usr/bin/env bash
# Sauvegarde de la nuit hors de GitHub Actions — service cron Railway « kairo-backup »
# (scripts/backup/Dockerfile, docs/BACKUP.md, docs/CRONS.md), 02:40 UTC.
#
#   dump (dump.sh) → restauration d'essai dans un Postgres JETABLE lancé ici (verify.sh)
#   → chiffrement age (clé PUBLIQUE) → dépôt dans le bucket privé → purge au-delà de 14 jours.
#
# Complète une nuit par mois, incrémentale les autres, légère pour recommencer une chaîne
# (docs/BACKUP.md § Complète, légère, incrémentale) : la complète relit tout le catalogue
# (~150 Mo d'egress Supabase), la légère ≈ 21 Mo (mesuré le 05/12), l'incrémentale ce qui a changé.
#   - complète s'il n'y a pas d'archive complète de moins de BACKUP_FULL_EVERY_DAYS jours (30) :
#     une complète en échec est refaite dès la nuit suivante ;
#   - sinon incrémentale si la dernière archive a son état dans le bucket (state/<archive>.keys.gz
#     et .meta : empreintes de clé et instantané, en clair, aucune donnée) et que sa chaîne compte
#     moins de BACKUP_CHAIN_MAX incrémentales (6) ;
#   - sinon légère (état absent, chaîne pleine, ou incrémentale en échec : repli dans la nuit).
# BACKUP_MODE=full|light|incr force. Chaque complète ou légère écrit l'état d'une nouvelle chaîne,
# calculé sur la restauration d'essai (rien relu de la prod pour ça).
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
#   SENTRY_DSN             projet kairo-workers : battement du moniteur Sentry « kairo-backup »
#                          (pas de battement à l'heure = e-mail de Sentry ; sans elle : rien)
#   BACKUP_RECORD_POOLER   0 pour ne pas écrire les octets lus dans kairo_config (garde-fou)
#                          sur le gabarit commun des e-mails techniques (alert.json, généré par emails/)
# Répétition sans bucket : RCLONE_CONFIG_BACKUPS_TYPE=local et BACKUP_S3_BUCKET=<dossier>.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
CHAIN_MAX=${BACKUP_CHAIN_MAX:-6}
# Une incrémentale ne se restaure qu'avec la base de sa chaîne : légères et incrémentales sont
# gardées KEEP_DAYS + une chaîne, pour que tout point des KEEP_DAYS derniers jours se restaure.
# Une chaîne couvre donc au plus CHAIN_MAX + 1 jours, nuits manquées comprises : au-delà (base
# plus vieille que ça), une légère recommence, sinon la purge effacerait sa base avant elle.
CHAIN_KEEP_DAYS=$((KEEP_DAYS + CHAIN_MAX + 1))
CHAIN_SPAN_SECONDS=$(((CHAIN_MAX + 1) * 86400))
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

# rx_bytes : octets reçus par le conteneur (Linux) ; vide ailleurs. Autour du dump : ce que la
# nuit a lu sur le pooler, invisible dans les journaux Supabase, compté par le garde-fou.
rx_bytes() {
  [[ -r /proc/net/dev ]] || return 0
  awk 'NR > 2 { sub(/^ */, ""); split($0, a, /[: ]+/); if (a[1] != "lo") s += a[2] } END { printf "%d", s }' /proc/net/dev
}
# record_pooler <octets> : quota_guard.pooler.<jour> dans kairo_config (quota_guard.py le lit) ;
# sans la colonne (migration 232 absente) ou sans base : rien, la nuit n'échoue pas pour ça.
record_pooler() {
  [[ "${BACKUP_RECORD_POOLER:-1}" != 0 && "$1" =~ ^[0-9]+$ ]] || return 0
  within 30 psql "$SUPABASE_DB_URL" -Xq -v ON_ERROR_STOP=1 -c "update public.kairo_config
     set quota_guard = jsonb_set(coalesce(quota_guard, '{}'), '{pooler}',
       coalesce(quota_guard->'pooler', '{}') || jsonb_build_object('$(date -u +%F)', $1::bigint))
   where id" >/dev/null 2>&1 && echo "   octets lus sur le pooler : $1 (notés pour le garde-fou)" || true
}
# stamp <nom d'archive> : sa date (kairo-<sorte>-AAAAMMJJ-HHMM[SS].tar.age), pour trier.
stamp() { sed -E 's/^kairo-[a-z]+-([0-9]{8}-[0-9]{4,6})\.tar\.age$/\1/'; }
# epoch_of <AAAAMMJJ-HHMM…> : secondes depuis 1970 (UTC), GNU date (conteneur) ou BSD (Mac) ;
# vide si illisible.
epoch_of() {
  local s=$1
  date -u -d "${s:0:4}-${s:4:2}-${s:6:2} ${s:9:2}:${s:11:2}" +%s 2>/dev/null \
    || date -u -j -f '%Y%m%d-%H%M' "${s:0:13}" +%s 2>/dev/null || true
}

# checkin <in_progress|ok|error> : battement du moniteur Sentry « kairo-backup » (40 2 * * *,
# docs/OBSERVABILITY.md). Une nuit sans « ok » — sauvegarde ratée OU cron qui n'a pas tourné —
# devient un e-mail de Sentry. Jamais bloquant : 5 s au plus, échec ignoré, DSN jamais affiché.
checkin() {
  local dsn=${SENTRY_DSN:-} key host project
  [[ "$dsn" =~ ^https://([0-9a-f]+)@([^/]+)/([0-9]+)$ ]] || return 0
  key=${BASH_REMATCH[1]} host=${BASH_REMATCH[2]} project=${BASH_REMATCH[3]}
  curl -sS -o /dev/null -m 5 "https://$host/api/$project/cron/kairo-backup/$key/?status=$1" 2>/dev/null || true
}

STAGE="réglages"
checkin in_progress
WORK=$(mktemp -d)
cleanup() {
  if [[ -f "$WORK/pg/postmaster.pid" ]]; then pg_ctl -D "$WORK/pg" -m immediate -w stop >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
}
trap 'status=$?; if (( status == 0 )); then checkin ok; else alert "$STAGE"; checkin error; fi; cleanup; exit $status' EXIT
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

STAGE="choix complète, légère ou incrémentale"
MODE=${BACKUP_MODE:-}
# Liste illisible (bucket injoignable) : complète, le choix sûr.
listing=$(within 60 rclone lsf "$DEST" --include 'kairo-{backup,light,incr}-*.tar.age' 2>/dev/null || echo "?")
latest=$(printf '%s\n' "$listing" | { grep -E '^kairo-[a-z]+-[0-9]' || true; } \
  | while read -r f; do printf '%s %s\n' "$(printf '%s' "$f" | stamp)" "$f"; done | sort | tail -n 1 | cut -d' ' -f2)
if [[ -z "$MODE" ]]; then
  recent=$(within 60 rclone lsf "$DEST" --include 'kairo-backup-*.tar.age' --max-age "${FULL_EVERY_DAYS}d" 2>/dev/null || true)
  if [[ "$listing" == "?" || -z "$recent" ]]; then MODE=full; else MODE=incr; fi
fi
if [[ "$MODE" == incr ]]; then
  # L'état de la dernière archive : sans lui (ou chaîne pleine), une légère recommence une chaîne.
  mkdir -p "$WORK/prev"
  if [[ -n "$latest" ]] \
    && within 60 rclone copyto "$DEST/state/$latest.meta" "$WORK/prev/meta" 2>/dev/null \
    && within 120 rclone copyto "$DEST/state/$latest.keys.gz" "$WORK/prev/keys.gz" 2>/dev/null \
    && gzip -dc "$WORK/prev/keys.gz" >"$WORK/prev/keys.tsv" 2>/dev/null; then
    chain=$(sed -n 's/^chain=//p' "$WORK/prev/meta")
    since=$(sed -n 's/^boundary=//p' "$WORK/prev/meta")
    base=$(sed -n 's/^base=//p' "$WORK/prev/meta")
    nkeys=$(sed -n 's/^keys=//p' "$WORK/prev/meta")
    schema=$(sed -n 's/^schema=//p' "$WORK/prev/meta")
    cluster=$(sed -n 's/^cluster=//p' "$WORK/prev/meta")
    born=$(epoch_of "$(printf '%s' "$base" | stamp)")
    # Un état amputé ferait manquer des effacements (la reprise le refuserait) : on le vérifie
    # (gzip a déjà vérifié son intégrité, `keys=` vérifie qu'il va avec son .meta).
    if ! [[ "$chain" =~ ^[0-9]+$ && "$since" =~ ^[0-9]+$ && -n "$base" \
      && "$schema" =~ ^[0-9a-f]{32}$ && "$cluster" =~ ^([0-9]+|\?)$ \
      && "$nkeys" == "$(wc -l <"$WORK/prev/keys.tsv" | tr -d ' ')" ]]; then
      echo "   état de $latest illisible : légère"; MODE=light
    elif (( chain >= CHAIN_MAX )) && [[ -z "${BACKUP_MODE:-}" ]]; then
      echo "   chaîne de $base pleine ($chain incrémentales) : légère"; MODE=light
    elif [[ -z "$born" ]] || (( $(date -u +%s) - born >= CHAIN_SPAN_SECONDS )); then
      echo "   base de la chaîne ($base) de plus de $((CHAIN_MAX + 1)) jours : légère"; MODE=light
    fi
  else
    echo "   pas d'état pour ${latest:-« aucune archive »} : légère"; MODE=light
  fi
fi
[[ "$MODE" == full || "$MODE" == light || "$MODE" == incr ]] || { echo "✗ BACKUP_MODE « $MODE » : full, light ou incr" >&2; exit 2; }
# Les complètes gardent leur nom d'avant (kairo-backup-*) ; les autres s'en distinguent.
kind=$MODE; [[ "$MODE" == full ]] && kind=backup
name="kairo-$kind-$(date -u +%Y%m%d-%H%M%S).tar.age"
echo "▶ sauvegarde $MODE ($name)"

rx0=$(rx_bytes)
if [[ "$MODE" == incr ]]; then
  STAGE="dump incrémental"
  if BACKUP_SINCE=$since BACKUP_PREV_KEYS="$WORK/prev/keys.tsv" BACKUP_PREV_SCHEMA=$schema \
    BACKUP_PREV_CLUSTER=$cluster BACKUP_NAME=$name BACKUP_PREV=$latest \
    BACKUP_BASE=$base within 600 "$HERE/incr.sh" "$WORK/backup" "$WORK/keys.tsv"; then
    printf 'boundary=%s\nchain=%s\nbase=%s\nschema=%s\ncluster=%s\n' \
      "$(sed -n 's/^boundary=//p' "$WORK/backup/meta.txt")" "$((chain + 1))" "$base" \
      "$(sed -n 's/^schema=//p' "$WORK/backup/meta.txt")" "$(sed -n 's/^cluster=//p' "$WORK/backup/meta.txt")" \
      >"$WORK/state.meta"
  else
    # Une incrémentale refusée (chaîne à recommencer, clés incohérentes, base muette) ne coûte
    # pas la nuit : légère.
    echo "⚠ incrémentale en échec : repli sur une légère cette nuit (docs/BACKUP.md § Incrémentales)" >&2
    rm -rf "$WORK/backup" "$WORK/keys.tsv"
    MODE=light; name="kairo-light-$(date -u +%Y%m%d-%H%M%S).tar.age"
  fi
fi
if [[ "$MODE" != incr ]]; then
  STAGE="dump"
  BACKUP_MODE=$MODE BACKUP_NAME=$name within 600 "$HERE/dump.sh" "$WORK/backup"
fi
rx1=$(rx_bytes)
[[ -n "$rx0" && -n "$rx1" ]] && record_pooler "$((rx1 - rx0))"

if [[ "$MODE" != incr ]]; then
  STAGE="restauration d'essai"
  # Postgres jetable, dans le conteneur : rien d'écouté hors de 127.0.0.1, détruit à la sortie.
  # Il donne aussi les clés suivies, départ de la chaîne d'incrémentales de cette archive.
  initdb -D "$WORK/pg" -U postgres --auth=trust >/dev/null
  pg_ctl -D "$WORK/pg" -o "-p $PORT -c listen_addresses=127.0.0.1 -k $WORK" -l "$WORK/pg.log" -w start >/dev/null
  VERIFY_DB_URL="postgresql://postgres@127.0.0.1:$PORT/postgres" VERIFY_KEYS_OUT="$WORK/keys.tsv" \
    within 600 "$HERE/verify.sh" "$WORK/backup"
  pg_ctl -D "$WORK/pg" -m fast -w stop >/dev/null
  printf 'boundary=%s\nchain=0\nbase=%s\nschema=%s\ncluster=%s\n' \
    "$(sed -n 's/^boundary=//p' "$WORK/backup/meta.txt")" "$name" \
    "$(cat "$WORK/keys.tsv.schema" 2>/dev/null || true)" "$(sed -n 's/^cluster=//p' "$WORK/backup/meta.txt")" \
    >"$WORK/state.meta"
fi

STAGE="chiffrement"
tar -C "$WORK/backup" -cf - . | age -r "$BACKUP_AGE_RECIPIENT" -o "$WORK/$name"
rm -rf "$WORK/backup"
size=$(du -h "$WORK/$name" | cut -f1)

STAGE="dépôt dans le bucket"
within 300 rclone copyto "$WORK/$name" "$DEST/$name"
[[ "$(within 60 rclone lsf "$DEST/$name")" == "$name" ]] || { echo "✗ archive absente du bucket après dépôt" >&2; exit 1; }
# L'état APRÈS l'archive : une archive sans état ne fait que forcer une légère la nuit suivante ;
# un état sans archive casserait la chaîne. Empreintes de clé et numéros de transaction seulement.
STAGE="état de la chaîne"
if [[ -f "$WORK/keys.tsv" ]]; then
  echo "keys=$(wc -l <"$WORK/keys.tsv" | tr -d ' ')" >>"$WORK/state.meta"
  gzip -c "$WORK/keys.tsv" >"$WORK/keys.gz"
  within 120 rclone copyto "$WORK/keys.gz" "$DEST/state/$name.keys.gz"
  within 60 rclone copyto "$WORK/state.meta" "$DEST/state/$name.meta"
else
  echo "⚠ pas d'état pour cette archive (table sans clé primaire) : la nuit suivante fera une légère"
fi

STAGE="purge"
within 120 rclone delete "$DEST" --min-age "${CHAIN_KEEP_DAYS}d" --include 'kairo-{light,incr}-*.tar.age'
within 120 rclone delete "$DEST/state" --min-age "${CHAIN_KEEP_DAYS}d" 2>/dev/null || true
# Une complète n'est effacée que s'il en reste une plus récente dans la fenêtre : jamais la dernière.
if [[ -n "$(within 60 rclone lsf "$DEST" --include 'kairo-backup-*.tar.age' --max-age "${FULL_KEEP_DAYS}d")" ]]; then
  within 120 rclone delete "$DEST" --min-age "${FULL_KEEP_DAYS}d" --include 'kairo-backup-*.tar.age'
fi
kept=$(within 60 rclone lsf "$DEST" --include 'kairo-{backup,light,incr}-*.tar.age' | wc -l | tr -d ' ')

STAGE="fin"
if [[ "$MODE" == incr ]]; then check="clés de la chaîne conformes au manifeste"; else check="restauration d'essai conforme au manifeste"; fi
echo "✅ sauvegarde $MODE $name ($size), $check ; $kept archive(s) gardée(s) (légères et incrémentales ${CHAIN_KEEP_DAYS} jours, complètes ${FULL_KEEP_DAYS})"
