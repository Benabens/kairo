#!/usr/bin/env bash
# Sauvegarde INCRÉMENTALE de la base Kairo (docs/BACKUP.md § Incrémentales) : seulement ce qui a
# changé depuis la sauvegarde précédente de la chaîne, lu dans UN instantané.
#
#   SUPABASE_DB_URL=… BACKUP_SINCE=<xid8> BACKUP_PREV_KEYS=<clés.tsv> \
#     BACKUP_PREV_SCHEMA=<empreinte> BACKUP_PREV_CLUSTER=<identifiant> \
#     [BACKUP_NAME=… BACKUP_PREV=… BACKUP_BASE=…] incr.sh <dossier de sortie> <clés à écrire>
#
# Refus (« chaîne à recommencer », nightly.sh fait alors une légère) : autre base que celle de la
# chaîne (identifiant du cluster : reprise, nouveau projet), frontière hors de cette base (numéro
# de transaction plus loin que le prochain : retour dans le temps), tables ou colonnes changées
# depuis la base de la chaîne (migration : la reprise rejoue sur la structure de la base), table
# sans clé primaire. Sans ces refus, une incrémentale manquerait des lignes en silence.
#
# Lignes écrites : celles qu'une transaction a écrites depuis l'instantané précédent (`xmin` au
# moins aussi récent que son xmin, BACKUP_SINCE : un sur-ensemble sûr de ce qu'il ne voyait pas),
# plus celles dont la clé n'était pas suivie (offre devenue référencée). Effacements : les
# empreintes de clé de la sauvegarde précédente (BACKUP_PREV_KEYS, état en clair du bucket,
# ENVOYÉES à la base : de l'ingress, gratuit) qui n'y existent plus. Seuls ces écarts sortent.
# Périmètre : celui de la légère, tout sauf le catalogue hors offres gardées (scope.sql).
#
# Écrit dans le dossier :
#   rows/<table>.copy    lignes écrites (COPY texte), empreinte de clé en 1re colonne
#   deleted/<table>.txt  empreintes des lignes effacées
#   tables.tsv           plan.sql : clé, colonnes, périmètre (ce que la reprise rejoue)
#   sequences.tsv        valeur de chaque séquence
#   manifest.tsv         lignes suivies par table (catalogue : son périmètre, 3e colonne « scope »)
#   meta.txt             date, mode=incr, nom, chaîne (prev, base), instantané (boundary)
# et, hors archive, les clés suivies après cette nuit : celles d'avant, moins celles sorties du
# périmètre, plus celles écrites. Leur nombre doit égaler le manifeste, table par table, sinon
# échec (nightly.sh se replie alors sur une légère) : la chaîne ne dérive jamais en silence.
# Rien ici n'affiche une ligne de données ; l'URL (mot de passe) n'est jamais affichée.
set -euo pipefail

OUT=${1:?usage : incr.sh <dossier de sortie> <clés à écrire>}
KEYS_OUT=${2:?usage : incr.sh <dossier de sortie> <clés à écrire>}
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL manquante (docs/BACKUP.md)}"
[[ "${BACKUP_SINCE:-}" =~ ^[0-9]+$ ]] || { echo "✗ BACKUP_SINCE (xid de l'instantané précédent) absent ou invalide" >&2; exit 2; }
[[ -f "${BACKUP_PREV_KEYS:-}" ]] || { echo "✗ BACKUP_PREV_KEYS (clés de la sauvegarde précédente) absent" >&2; exit 2; }
[[ "${BACKUP_PREV_SCHEMA:-}" =~ ^[0-9a-f]{32}$ ]] || { echo "✗ BACKUP_PREV_SCHEMA (empreinte de la structure) absente ou invalide" >&2; exit 2; }
[[ "${BACKUP_PREV_CLUSTER:-}" =~ ^([0-9]+|\?)$ ]] || { echo "✗ BACKUP_PREV_CLUSTER (identifiant de la base) absent ou invalide" >&2; exit 2; }
SINCE32=$((BACKUP_SINCE % 4294967296))  # `xmin` d'une ligne : 32 bits, comparé en âge
HERE="$(cd "$(dirname "$0")" && pwd)"
export PGTZ=UTC LC_ALL=C

mkdir -p "$OUT/rows" "$OUT/deleted"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/gone"

# Une session, une transaction (lecture répétable) : tout ce qui suit lit le même instantané.
# Le plan (plan.sql, table temporaire `_plan`) donne les requêtes de chaque table.
psql "$SUPABASE_DB_URL" -XAtq -v ON_ERROR_STOP=1 >/dev/null 2>"$WORK/err" <<SQL || {
begin transaction isolation level repeatable read;
create temp table _prev (t text not null, h text not null);
\\copy _prev from '$BACKUP_PREV_KEYS'
create index on _prev (t, h);
analyze _prev;
\\i '$HERE/scope.sql'
\\i '$HERE/plan.sql'
do \$guard\$
declare
  next_xid bigint := pg_snapshot_xmax(pg_current_snapshot())::text::bigint;
  here text := case when has_function_privilege('pg_catalog.pg_control_system()', 'execute')
                    then (select system_identifier::text from pg_control_system()) else '?' end;
begin
  if exists (select 1 from _plan where key = '') then
    raise exception 'chaîne à recommencer : table sans clé primaire (%)',
      (select string_agg(name, ', ') from _plan where key = '');
  end if;
  if here <> '$BACKUP_PREV_CLUSTER' then
    raise exception 'chaîne à recommencer : autre base que celle de la chaîne (reprise, nouveau projet)';
  end if;
  if $BACKUP_SINCE > next_xid or next_xid - $BACKUP_SINCE > 1000000000 then
    raise exception 'chaîne à recommencer : frontière % hors de cette base (prochain numéro %)',
      $BACKUP_SINCE, next_xid;
  end if;
  if (select print from _schema) <> '$BACKUP_PREV_SCHEMA' then
    raise exception 'chaîne à recommencer : tables ou colonnes changées depuis la base de la chaîne';
  end if;
end
\$guard\$;
\\o '$WORK/boundary'
select pg_snapshot_xmin(pg_current_snapshot())::text;
select 'cluster=' || case when has_function_privilege('pg_catalog.pg_control_system()', 'execute')
                          then (select system_identifier::text from pg_control_system()) else '?' end;
select 'schema=' || print from _schema;
select 'server_version=' || current_setting('server_version');
select 'migration=' || coalesce(case when to_regclass('supabase_migrations.schema_migrations') is not null
  then (xpath('/row/v/text()', query_to_xml('select max(version) as v from supabase_migrations.schema_migrations', false, true, '')))[1]::text end, '?');
\\o '$OUT/tables.tsv'
select concat_ws(E'\t', name, key, xcols, scope, cols) from _plan order by name;
\\o '$WORK/run.sql'
select format('copy (select %s, %s from %s x where %s and (age(x.xmin) <= age(%L::xid) or not exists '
              '(select 1 from _prev p where p.t = %L and p.h = %s))) to stdout \\g %L',
              key, xcols, name, scope, '$SINCE32', name, key, '$OUT/rows/' || name || '.copy')
from _plan order by name;
select format('copy (select h from _prev where t = %L except select %s from %s x where %s) to stdout \\g %L',
              name, key, name, scope, '$WORK/gone/' || name)
from _plan order by name;
select format('copy (select h from _prev where t = %L except select %s from %s x) to stdout \\g %L',
              name, key, name, '$OUT/deleted/' || name || '.txt')
from _plan order by name;
select '\\o ''$OUT/manifest.tsv''';
select format('select concat_ws(E''\\t'', %L, count(*), %L) from %s x where %s;',
              name, case when scope <> 'true' then 'scope' end, name, scope)
from _plan order by name;
select '\\o ''$OUT/sequences.tsv''';
select 'select concat_ws(E''\\t'', format(''%I.%I'', schemaname, sequencename), last_value) '
       'from pg_sequences where schemaname in (''public'', ''reseau'') order by 1;';
select '\\o';
\\o
\\i '$WORK/run.sql'
rollback;
SQL
  echo "✗ lecture incrémentale en échec : $(head -n 3 "$WORK/err" | sed -E 's#postgres(ql)?://[^ ]*#<url>#g')" >&2
  exit 1
}

# Les clés suivies après cette nuit, puis le contrôle : autant de clés que de lignes, par table.
awk -F'\t' -v OFS='\t' -v prev="$BACKUP_PREV_KEYS" '
  FNR == 1 { n = split(FILENAME, p, "/"); t = p[n]; sub(/\.copy$/, "", t); kind = p[n - 1] }
  FILENAME == prev { have[$1 OFS $2] = 1; next }
  kind == "gone" { delete have[t OFS $1]; next }
  kind == "rows" { have[t OFS $1] = 1 }
  END { for (k in have) print k }
' "$BACKUP_PREV_KEYS" "$WORK"/gone/* "$OUT"/rows/*.copy \
  | awk -F'\t' 'FILENAME == ARGV[1] { keep[$1] = 1; next } ($1 in keep)' "$OUT/manifest.tsv" - \
  | sort >"$KEYS_OUT"
awk -F'\t' -v keys="$KEYS_OUT" '
  FILENAME == keys { n[$1]++; next }
  { if ((n[$1] + 0) != $2) { printf "   ✗ %s : %d clé(s) suivie(s), %d ligne(s)\n", $1, n[$1], $2 > "/dev/stderr"; bad = 1 } }
  END { exit bad }
' "$KEYS_OUT" "$OUT/manifest.tsv" || { echo "✗ clés de la chaîne incohérentes avec la base : incrémentale refusée" >&2; exit 1; }

boundary=$(sed -n 1p "$WORK/boundary")
[[ "$boundary" =~ ^[0-9]+$ ]] || { echo "✗ instantané illisible" >&2; exit 1; }
{
  echo "taken_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "mode=incr"
  echo "name=${BACKUP_NAME:-}"
  echo "prev=${BACKUP_PREV:-}"
  echo "base=${BACKUP_BASE:-}"
  echo "since=$BACKUP_SINCE"
  echo "boundary=$boundary"
  sed -n '2,$p' "$WORK/boundary"
} >"$OUT/meta.txt"

rows=$(cat "$OUT"/rows/*.copy | wc -l | tr -d ' ')
gone=$(cat "$OUT"/deleted/*.txt | wc -l | tr -d ' ')
find "$OUT/rows" "$OUT/deleted" -type f -empty -delete
echo "✅ incrémentale écrite : $rows ligne(s) écrite(s), $gone effacée(s) depuis l'instantané $BACKUP_SINCE ; $(wc -l <"$KEYS_OUT" | tr -d ' ') clés suivies"
