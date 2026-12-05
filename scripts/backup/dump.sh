#!/usr/bin/env bash
# Sauvegarde logique de la base Kairo (Supabase, offre gratuite : pas de sauvegarde gérée).
#
#   SUPABASE_DB_URL=postgresql://… [BACKUP_MODE=full|light] scripts/backup/dump.sh <dossier de sortie>
#
# Écrit dans le dossier :
#   kairo-auth.dump   auth.users + auth.identities (les comptes : sans eux, aucun user_id ne se rattache)
#   kairo-data.dump   schémas public + reseau (structure, données, politiques, droits)
#   manifest.tsv      nombre de lignes par table, pris dans LE MÊME instantané que les deux dumps
#   meta.txt          date, mode, nom (BACKUP_NAME), version du serveur et de pg_dump, xmin de
#                     l'instantané (boundary : départ de l'incrémentale suivante, incr.sh) et
#                     dernière migration appliquée (la structure à donner à une cible de reprise)
#
# Mode `light` (au départ de chaque chaîne d'incrémentales, docs/BACKUP.md § Complète, légère, incrémentale) : le catalogue partagé
# (`opportunity`, ~120 Mo) et les lectures calculées (`opportunity_user`, ~30 Mo) font plus de
# 95 % de la base et se relisaient en entier chaque nuit — l'essentiel de l'egress de novembre.
# Leurs données sortent du dump ; ne restent que les offres dont une autre table dépend (clé
# étrangère : candidature, échéance, job…) ou ajoutées à la main par un compte, et leurs
# lectures, dans `catalogue-opportunity.copy` et `catalogue-opportunity_user.copy` (COPY texte,
# même instantané). Tout le reste (comptes, candidatures, réseau, réglages…) est entier.
# Mode `full` (le défaut, et une nuit par mois) : tout, comme avant.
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
MODE=${BACKUP_MODE:-full}
# Tables du catalogue, lourdes et refaites par le scraper : hors du dump léger (sauf le sous-ensemble ci-dessous).
CATALOGUE=(public.opportunity public.opportunity_user)
[[ "$MODE" == full || "$MODE" == light ]] || { echo "✗ BACKUP_MODE « $MODE » : full ou light" >&2; exit 2; }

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
echo "▶ dump des données (${SCHEMAS[*]}, mode $MODE)"
exclude_flags=()
if [[ "$MODE" == light ]]; then for t in "${CATALOGUE[@]}"; do exclude_flags+=(--exclude-table-data="$t"); done; fi
pg_dump "$SUPABASE_DB_URL" --format=custom --snapshot="$SNAPSHOT" "${schema_flags[@]}" ${exclude_flags[@]+"${exclude_flags[@]}"} --file="$OUT/kairo-data.dump"

if [[ "$MODE" == light ]]; then
  # Les offres à garder : toute offre qu'une clé étrangère vise (hors opportunity_user, calculée),
  # lue dans le catalogue système — une table ajoutée demain est prise sans retoucher ce script —
  # plus celles qu'un compte a ajoutées à la main (rien à rescraper). Leurs lectures suivent.
  # `copy … to stdout \\g fichier` et non `\\copy` : seul le premier lit la variable :refs.
  echo "▶ catalogue : offres référencées seulement"
  psql "$SUPABASE_DB_URL" -XAtq -v ON_ERROR_STOP=1 >/dev/null <<SQL
begin transaction isolation level repeatable read, read only;
set transaction snapshot '$SNAPSHOT';
select coalesce(string_agg(format('select %I from %I.%I where %I is not null', a.attname, n.nspname, c.relname, a.attname), ' union '),
                'select null::uuid where false') as refs
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
where k.contype = 'f' and k.confrelid = 'public.opportunity'::regclass
  and k.conrelid <> 'public.opportunity_user'::regclass and cardinality(k.conkey) = 1
\\gset
-- Colonnes écrites seulement (les colonnes générées se recalculent au chargement), dans l'ordre
-- de la table ; la liste accompagne chaque fichier pour que le chargement les nomme.
select string_agg(quote_ident(attname), ', ' order by attnum) filter (where attrelid = 'public.opportunity'::regclass) as opp_cols,
       string_agg(quote_ident(attname), ', ' order by attnum) filter (where attrelid = 'public.opportunity_user'::regclass) as reading_cols
from pg_attribute
where attrelid in ('public.opportunity'::regclass, 'public.opportunity_user'::regclass)
  and attnum > 0 and not attisdropped and attgenerated = ''
\\gset
\\o '$OUT/catalogue-opportunity.columns'
\\qecho :opp_cols
\\o '$OUT/catalogue-opportunity_user.columns'
\\qecho :reading_cols
\\o
copy (select :opp_cols from public.opportunity where added_by is not null or id in (:refs)) to stdout \\g '$OUT/catalogue-opportunity.copy'
copy (select :reading_cols from public.opportunity_user where opportunity_id in (select id from public.opportunity where added_by is not null or id in (:refs))) to stdout \\g '$OUT/catalogue-opportunity_user.copy'
commit;
SQL
fi

# Manifeste : compte exact de chaque table, dans la session qui tient l'instantané.
cat >&3 <<SQL
select n.nspname || '.' || c.relname || E'\t' ||
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and (n.nspname in ('public', 'reseau') or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
order by 1;
select 'server_version=' || current_setting('server_version');
select 'boundary=' || pg_snapshot_xmin(pg_current_snapshot())::text;
select 'cluster=' || case when has_function_privilege('pg_catalog.pg_control_system()', 'execute')
                          then (select system_identifier::text from pg_control_system()) else '?' end;
select 'migration=' || coalesce(case when to_regclass('supabase_migrations.schema_migrations') is not null
  then (xpath('/row/v/text()', query_to_xml('select max(version) as v from supabase_migrations.schema_migrations', false, true, '')))[1]::text end, '?');
commit;
SQL
exec 3>&-
wait "$HOLDER" || { echo "✗ lecture du manifeste en échec" >&2; exit 1; }

sed -n '2,$p' "$WORK/out" | grep -Ev '^(server_version|boundary|cluster|migration)=' >"$OUT/manifest.tsv"
if [[ "$MODE" == light ]]; then
  # Le manifeste décrit ce que contient la sauvegarde : pour le catalogue, les lignes copiées
  # (COPY texte : une ligne par rangée, les retours à la ligne des valeurs sont échappés).
  for t in "${CATALOGUE[@]}"; do
    n=$(wc -l <"$OUT/catalogue-${t#public.}.copy" | tr -d ' ')
    awk -F'\t' -v t="$t" -v n="$n" 'BEGIN { OFS = "\t" } $1 == t { $2 = n } { print }' "$OUT/manifest.tsv" >"$OUT/manifest.tmp"
    mv "$OUT/manifest.tmp" "$OUT/manifest.tsv"
  done
fi
{
  echo "taken_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "mode=$MODE"
  echo "name=${BACKUP_NAME:-}"
  grep -E '^(server_version|boundary|cluster|migration)=' "$WORK/out"
  echo "pg_dump=$(pg_dump --version)"
} >"$OUT/meta.txt"

[[ -s "$OUT/manifest.tsv" ]] || { echo "✗ manifeste vide" >&2; exit 1; }
echo "✅ sauvegarde écrite : $(wc -l <"$OUT/manifest.tsv" | tr -d ' ') tables, $(awk -F'\t' '{s+=$2} END {print s}' "$OUT/manifest.tsv") lignes"
