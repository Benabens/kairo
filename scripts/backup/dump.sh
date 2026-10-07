#!/usr/bin/env bash
# Sauvegarde logique de la base Kairo (Supabase, offre gratuite : pas de sauvegarde gérée).
#
#   SUPABASE_DB_URL=postgresql://… scripts/backup/dump.sh <dossier de sortie>
#
# Écrit dans le dossier :
#   kairo-auth.dump   auth.users + auth.identities (les comptes : sans eux, aucun user_id ne se rattache)
#   kairo-data.dump   schémas public + reseau (structure, données, politiques, droits)
#   manifest.tsv      nombre de lignes par table, pris dans LE MÊME instantané que les deux dumps
#   meta.txt          date, version du serveur, version de pg_dump
#
# Les trois lectures partagent un instantané exporté (pg_export_snapshot) : le manifeste
# décrit exactement ce que contiennent les dumps, même si la base est écrite pendant ce temps.
# Rien de ce script n'affiche une ligne de données ; l'URL (mot de passe) n'est jamais affichée.
# Connexion : le pooler en mode SESSION (port 5432), seul joignable en IPv4 depuis GitHub.
set -euo pipefail

OUT=${1:?usage : dump.sh <dossier de sortie>}
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL manquante (docs/BACKUP.md)}"
SCHEMAS=(public reseau)
AUTH_TABLES=(auth.users auth.identities)

mkdir -p "$OUT"
WORK=$(mktemp -d)
mkfifo "$WORK/in"
# Session tenue ouverte : elle porte l'instantané tant que les dumps tournent.
psql "$SUPABASE_DB_URL" -XAtq -v ON_ERROR_STOP=1 <"$WORK/in" >"$WORK/out" 2>"$WORK/err" &
HOLDER=$!
exec 3>"$WORK/in"
cleanup() { exec 3>&- 2>/dev/null || true; wait "$HOLDER" 2>/dev/null || true; rm -rf "$WORK"; }
trap cleanup EXIT

echo "begin transaction isolation level repeatable read, read only; select pg_export_snapshot();" >&3
SNAPSHOT=""
for _ in $(seq 1 100); do
  SNAPSHOT=$(head -n 1 "$WORK/out" 2>/dev/null || true)
  [[ -n "$SNAPSHOT" ]] && break
  kill -0 "$HOLDER" 2>/dev/null || break
  sleep 0.2
done
[[ -n "$SNAPSHOT" ]] || { echo "✗ connexion ou instantané impossible : $(head -n 3 "$WORK/err" | sed -E 's#postgres(ql)?://[^ ]*#<url>#g')" >&2; exit 1; }

schema_flags=(); for s in "${SCHEMAS[@]}"; do schema_flags+=(--schema="$s"); done
table_flags=(); for t in "${AUTH_TABLES[@]}"; do table_flags+=(--table="$t"); done

echo "▶ dump des comptes (${AUTH_TABLES[*]})"
pg_dump "$SUPABASE_DB_URL" --format=custom --snapshot="$SNAPSHOT" "${table_flags[@]}" --file="$OUT/kairo-auth.dump"
echo "▶ dump des données (${SCHEMAS[*]})"
pg_dump "$SUPABASE_DB_URL" --format=custom --snapshot="$SNAPSHOT" "${schema_flags[@]}" --file="$OUT/kairo-data.dump"

# Manifeste : compte exact de chaque table, dans la session qui tient l'instantané.
cat >&3 <<SQL
select n.nspname || '.' || c.relname || E'\t' ||
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and (n.nspname in ('public', 'reseau') or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
order by 1;
select 'server_version=' || current_setting('server_version');
commit;
SQL
exec 3>&-
wait "$HOLDER" || { echo "✗ lecture du manifeste en échec" >&2; exit 1; }

sed -n '2,$p' "$WORK/out" | grep -v '^server_version=' >"$OUT/manifest.tsv"
{
  echo "taken_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  grep '^server_version=' "$WORK/out"
  echo "pg_dump=$(pg_dump --version)"
} >"$OUT/meta.txt"

[[ -s "$OUT/manifest.tsv" ]] || { echo "✗ manifeste vide" >&2; exit 1; }
echo "✅ sauvegarde écrite : $(wc -l <"$OUT/manifest.tsv" | tr -d ' ') tables, $(awk -F'\t' '{s+=$2} END {print s}' "$OUT/manifest.tsv") lignes"
