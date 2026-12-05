#!/usr/bin/env bash
# Essai de restauration : recharge une sauvegarde dans un Postgres JETABLE et compare
# chaque table au manifeste. Une sauvegarde jamais restaurée n'est pas une sauvegarde.
#
#   VERIFY_DB_URL=postgresql://postgres@127.0.0.1:5432/postgres scripts/backup/verify.sh <dossier>
#
# VERIFY_DB_URL désigne la base de maintenance d'un serveur jetable (CI : service
# postgres:17 ; Mac : scraper/tests/pg/embedded.sh). Le script y crée la base
# `kairo_restore_check`, la remplit, la compare, puis la supprime. Jamais la prod :
# refus net si l'hôte ressemble à Supabase.
#
# VERIFY_KEYS_OUT=<fichier> : écrit aussi, depuis la copie restaurée, les empreintes de clé des
# lignes suivies (plan.sql, périmètre scope.sql) : le départ d'une chaîne d'incrémentales
# (incr.sh), calculé ici sans rien relire de la prod.
set -euo pipefail

DIR=${1:?usage : verify.sh <dossier de sauvegarde>}
: "${VERIFY_DB_URL:?VERIFY_DB_URL manquante}"
case "$VERIFY_DB_URL" in
  *supabase.co*|*supabase.com*) echo "✗ VERIFY_DB_URL pointe vers Supabase — l'essai se fait sur un serveur jetable." >&2; exit 2 ;;
esac
HERE="$(cd "$(dirname "$0")" && pwd)"
DB=kairo_restore_check
TARGET="${VERIFY_DB_URL%/*}/$DB"

for f in kairo-auth.dump kairo-data.dump manifest.tsv; do
  [[ -s "$DIR/$f" ]] || { echo "✗ $f absent ou vide dans $DIR" >&2; exit 1; }
done
pg_restore --list "$DIR/kairo-auth.dump" >/dev/null
pg_restore --list "$DIR/kairo-data.dump" >/dev/null

psql "$VERIFY_DB_URL" -Xq -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB"
drop_db() { psql "$VERIFY_DB_URL" -Xq -c "drop database if exists $DB" >/dev/null 2>&1 || true; }
trap drop_db EXIT

psql "$TARGET" -Xq -v ON_ERROR_STOP=1 -f "$HERE/prelude.sql"
# Rôles visés par les droits du dump, créés vides sur le serveur d'essai : un rôle ajouté par
# une migration (kairo_mcp, 187, le 27/10) faisait échouer la restauration d'essai, donc toute
# la sauvegarde de la nuit, jusqu'au 08/11. Lus dans le dump, jamais listés à la main.
pg_restore --schema-only -f - "$DIR/kairo-data.dump" 2>/dev/null \
  | grep -E '^(GRANT|REVOKE) ' | grep -oE ' (TO|FROM) [a-z_][a-z0-9_]*' | awk '{print $2}' | sort -u \
  | while read -r role; do
      [ "$role" = "public" ] && continue
      psql "$TARGET" -Xq -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$role') then execute format('create role %I nologin', '$role'); end if; end \$\$" >/dev/null 2>&1 || true
    done
# Comptes : le déclencheur d'inscription posé sur auth.users appelle une fonction de
# `public` qui n'existe pas encore à cet instant — avertissement attendu, d'où `|| true`.
# Le contrôle qui compte est la comparaison des lignes plus bas.
pg_restore --dbname="$TARGET" --no-owner "$DIR/kairo-auth.dump" >/dev/null 2>"$DIR/.restore-auth.log" || true
# Données : aucune erreur tolérée. Le dump recrée le schéma `public` lui-même. En trois temps
# (structure, données, puis index et clés) : une sauvegarde légère charge entre les deux
# derniers les offres gardées du catalogue, que les clés étrangères attendent.
psql "$TARGET" -Xq -v ON_ERROR_STOP=1 -c "drop schema if exists public cascade" 2>/dev/null
pg_restore --dbname="$TARGET" --no-owner --exit-on-error --section=pre-data "$DIR/kairo-data.dump" >/dev/null
pg_restore --dbname="$TARGET" --no-owner --exit-on-error --section=data "$DIR/kairo-data.dump" >/dev/null
for t in opportunity opportunity_user; do
  [[ -f "$DIR/catalogue-$t.copy" ]] || continue
  psql "$TARGET" -Xq -v ON_ERROR_STOP=1 -c "\\copy public.$t ($(cat "$DIR/catalogue-$t.columns")) from '$DIR/catalogue-$t.copy'"
done
pg_restore --dbname="$TARGET" --no-owner --exit-on-error --section=post-data "$DIR/kairo-data.dump" >/dev/null

FAIL=0
TOTAL=0
while IFS=$'\t' read -r table expected; do
  [[ -n "$table" ]] || continue
  schema=${table%%.*}; name=${table#*.}
  actual=$(psql "$TARGET" -XAtq -c "select count(*) from \"$schema\".\"$name\"" 2>/dev/null || echo "absente")
  if [[ "$actual" == "$expected" ]]; then
    TOTAL=$((TOTAL + expected))
  else
    echo "   ✗ $table : $actual restaurée(s), $expected attendue(s)"; FAIL=1
  fi
done <"$DIR/manifest.tsv"
rm -f "$DIR/.restore-auth.log"

(( FAIL == 0 )) || { echo "✗ restauration incomplète" >&2; exit 1; }
if [[ -n "${VERIFY_KEYS_OUT:-}" ]]; then
  # Une instruction COPY par table, tirée du plan, toutes vers le même fichier (\o) ; à côté,
  # l'empreinte de la structure (`<fichier>.schema`, plan.sql). Une table sans clé primaire :
  # pas d'état (la chaîne ne peut pas la suivre), la sauvegarde reste bonne.
  PGTZ=UTC psql "$TARGET" -XAtq -v ON_ERROR_STOP=1 >/dev/null <<SQL
\\i '$HERE/scope.sql'
\\i '$HERE/plan.sql'
\\o '$VERIFY_KEYS_OUT.nokey'
select name from _plan where key = '' order by name;
\\o '$VERIFY_KEYS_OUT.schema'
select print from _schema;
\\o '$VERIFY_KEYS_OUT.sql'
select format('copy (select %L, %s from %s x where %s) to stdout;', name, key, name, scope)
from _plan where key <> '' order by name;
\\o '$VERIFY_KEYS_OUT'
\\i '$VERIFY_KEYS_OUT.sql'
\\o
SQL
  rm -f "$VERIFY_KEYS_OUT.sql"
  if [[ -s "$VERIFY_KEYS_OUT.nokey" ]]; then
    echo "   ⚠ table(s) sans clé primaire ($(paste -sd, "$VERIFY_KEYS_OUT.nokey")) : pas d'état, pas d'incrémentale"
    rm -f "$VERIFY_KEYS_OUT" "$VERIFY_KEYS_OUT.schema"
  else
    LC_ALL=C sort -o "$VERIFY_KEYS_OUT" "$VERIFY_KEYS_OUT"
    echo "   clés suivies : $(wc -l <"$VERIFY_KEYS_OUT" | tr -d ' ')"
  fi
  rm -f "$VERIFY_KEYS_OUT.nokey"
fi
echo "✅ restauration vérifiée : $(wc -l <"$DIR/manifest.tsv" | tr -d ' ') tables, $TOTAL lignes identiques au manifeste"
