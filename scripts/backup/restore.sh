#!/usr/bin/env bash
# Restauration RÉELLE d'une sauvegarde Kairo dans un projet Supabase (reprise après sinistre).
#
#   RESTORE_DB_URL=postgresql://… scripts/backup/restore.sh <dossier déchiffré> --confirm <hôte>
#
# Préalable : la cible porte déjà la structure (migrations 001 → N appliquées, donc
# politiques, droits et déclencheurs) et AUCUN compte. Le script ne charge que les
# DONNÉES : comptes d'abord, puis public + reseau, déclencheurs suspendus le temps du
# chargement (session_replication_role = replica), puis il compare chaque table au
# manifeste. Les lignes posées par les migrations (profil initial…) sont remplacées par
# celles de la sauvegarde.
#
# Garde-fous : `--confirm` doit répéter l'hôte de RESTORE_DB_URL ; refus si la cible a
# déjà un compte (on ne restaure jamais par-dessus une base vivante). Procédure
# complète : docs/BACKUP.md.
set -euo pipefail

DIR=${1:?usage : restore.sh <dossier> --confirm <hôte>}
[[ "${2:-}" == "--confirm" && -n "${3:-}" ]] || { echo "usage : restore.sh <dossier> --confirm <hôte de la base cible>" >&2; exit 2; }
: "${RESTORE_DB_URL:?RESTORE_DB_URL manquante}"
HOST=$(printf '%s' "$RESTORE_DB_URL" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/?]+).*#\2#')
[[ "$HOST" == "$3" ]] || { echo "✗ --confirm « $3 » ne correspond pas à l'hôte de RESTORE_DB_URL (« $HOST »)." >&2; exit 2; }

for f in kairo-auth.dump kairo-data.dump manifest.tsv; do
  [[ -s "$DIR/$f" ]] || { echo "✗ $f absent ou vide dans $DIR" >&2; exit 1; }
done
q() { psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -c "$1"; }

[[ "$(q "select to_regclass('public.opportunity') is not null")" == t ]] \
  || { echo "✗ la cible n'a pas la structure Kairo : appliquer d'abord les migrations." >&2; exit 1; }
[[ "$(q "select count(*) from auth.users")" == 0 ]] \
  || { echo "✗ la cible a déjà des comptes : restauration refusée." >&2; exit 1; }

TABLES=$(awk -F'\t' '$1 !~ /^auth\./ {split($1, p, "."); printf "%s\"%s\".\"%s\"", sep, p[1], p[2]; sep=", "}' "$DIR/manifest.tsv")
echo "▶ vidage des tables de la cible (lignes posées par les migrations)"
q "truncate $TABLES cascade"

export PGOPTIONS="-c session_replication_role=replica"
echo "▶ comptes"
pg_restore --dbname="$RESTORE_DB_URL" --data-only --no-owner --exit-on-error "$DIR/kairo-auth.dump"
echo "▶ données (public, reseau)"
pg_restore --dbname="$RESTORE_DB_URL" --data-only --no-owner --exit-on-error "$DIR/kairo-data.dump"
unset PGOPTIONS

FAIL=0
while IFS=$'\t' read -r table expected; do
  [[ -n "$table" ]] || continue
  actual=$(q "select count(*) from \"${table%%.*}\".\"${table#*.}\"" 2>/dev/null || echo "absente")
  [[ "$actual" == "$expected" ]] || { echo "   ✗ $table : $actual restaurée(s), $expected attendue(s)"; FAIL=1; }
done <"$DIR/manifest.tsv"
(( FAIL == 0 )) || { echo "✗ restauration incomplète" >&2; exit 1; }
echo "✅ restauration terminée : chaque table correspond au manifeste ($(grep '^taken_at=' "$DIR/meta.txt" 2>/dev/null || echo 'date inconnue'))"
