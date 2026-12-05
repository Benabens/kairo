#!/bin/zsh
# Applique à la base de STAGING les migrations du dépôt qu'elle n'a pas encore (registre
# kairo_staging.applied), dans l'ordre. Jamais la prod (garde-fou de sql.sh).
#   scripts/staging/migrate.sh            # toutes celles qui manquent
#   scripts/staging/migrate.sh --list     # ce qui manque, sans rien appliquer
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
APPLIED="$("$HERE/sql.sh" "create schema if not exists kairo_staging; create table if not exists kairo_staging.applied (name text primary key, at timestamptz not null default now()); select coalesce(json_agg(name), '[]') as names from kairo_staging.applied;")"
missing=()
for f in "$ROOT"/supabase/migrations/*.sql; do
  [[ "$APPLIED" == *"${f:t}"* ]] || missing+=("$f")
done
echo "${#missing[@]} migration(s) à appliquer"
[[ "${1:-}" == "--list" ]] && { for f in "${missing[@]}"; do echo "  ${f:t}"; done; exit 0; }
for f in "${missing[@]}"; do
  name="${f:t}"
  { cat "$f"; print -r -- ""; print -r -- ";"; print -r -- "insert into kairo_staging.applied (name) values ('$name');"; } > "$TMP/m.sql"
  if ! "$HERE/sql.sh" -f "$TMP/m.sql" > "$TMP/out" 2>&1 || grep -q '"_tag":"Error"\|ERROR:' "$TMP/out"; then
    echo "ÉCHEC : $name"; head -c 1500 "$TMP/out"; echo; exit 1
  fi
  echo "✓ $name"
done
