#!/usr/bin/env bash
# Restauration RÉELLE d'une sauvegarde Kairo dans un projet Supabase (reprise après sinistre).
#
#   RESTORE_DB_URL=postgresql://… scripts/backup/restore.sh <dossier déchiffré> --confirm <hôte> \
#     [--catalogue <dossier complet>] [--incr <incrémentale 1> <incrémentale 2> …]
#
# Sauvegarde LÉGÈRE (meta.txt : mode=light, docs/BACKUP.md § Complète, légère, incrémentale) : le catalogue
# n'y a que les offres dont dépend une autre table, et leurs lectures. `--catalogue` remet d'abord
# tout le catalogue de la dernière sauvegarde COMPLÈTE (déchiffrée à part), puis les offres de la
# légère par-dessus (plus récentes). Sans lui, le scraper remplit le catalogue au prochain passage.
#
# Incrémentales (meta.txt : mode=incr, docs/BACKUP.md § Incrémentales) : `--incr` les rejoue dans
# l'ordre par-dessus le dossier donné (la base de leur chaîne, complète ou légère) : effacements,
# puis lignes écrites, puis séquences. Chaque maillon est vérifié (son `prev` est le `name` du
# précédent), et le contrôle final se fait sur le manifeste de la DERNIÈRE incrémentale.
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

USAGE="usage : restore.sh <dossier> --confirm <hôte de la base cible> [--catalogue <dossier complet>] [--incr <dossier>…]"
DIR=${1:?$USAGE}
[[ "${2:-}" == "--confirm" && -n "${3:-}" ]] || { echo "$USAGE" >&2; exit 2; }
CONFIRM=$3
shift 3
FULL=""
INCRS=()
while (( $# )); do
  case "$1" in
    --catalogue)
      [[ -s "${2:-}/kairo-data.dump" ]] || { echo "✗ --catalogue <dossier d'une sauvegarde complète déchiffrée>" >&2; exit 2; }
      FULL=$2; shift 2 ;;
    --incr)
      shift
      while (( $# )) && [[ "$1" != --* ]]; do INCRS+=("$1"); shift; done ;;
    *) echo "$USAGE" >&2; exit 2 ;;
  esac
done
meta() { sed -n "s/^$2=//p" "$1/meta.txt" 2>/dev/null | head -n 1; }
# La chaîne : chaque incrémentale suit le maillon d'avant (son prev = le name de celui-ci).
link=$(meta "$DIR" name)
for d in ${INCRS[@]+"${INCRS[@]}"}; do
  [[ "$(meta "$d" mode)" == incr && -s "$d/tables.tsv" && -s "$d/manifest.tsv" ]] \
    || { echo "✗ $d n'est pas une incrémentale déchiffrée (meta.txt, tables.tsv, manifest.tsv)" >&2; exit 2; }
  [[ -n "$link" && "$(meta "$d" prev)" == "$link" ]] \
    || { echo "✗ chaîne rompue : $d suit « $(meta "$d" prev) », pas « ${link:-?} »" >&2; exit 2; }
  link=$(meta "$d" name)
done
: "${RESTORE_DB_URL:?RESTORE_DB_URL manquante}"
HOST=$(printf '%s' "$RESTORE_DB_URL" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/?]+).*#\2#')
[[ "$HOST" == "$CONFIRM" ]] || { echo "✗ --confirm « $CONFIRM » ne correspond pas à l'hôte de RESTORE_DB_URL (« $HOST »)." >&2; exit 2; }

for f in kairo-auth.dump kairo-data.dump manifest.tsv; do
  [[ -s "$DIR/$f" ]] || { echo "✗ $f absent ou vide dans $DIR" >&2; exit 1; }
done
q() { psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -c "$1"; }
export PGTZ=UTC  # empreintes de clé (plan.sql) : la même sortie texte que sur la prod

# apply_incr <dossier> : une incrémentale, en une transaction (rôle « replica » : ni déclencheurs
# ni cascades). Par table : effacements par empreinte de clé, ancienne version des lignes écrites
# (et, pour une offre, une autre qui porte la même empreinte, ou la même adresse au catalogue :
# l'adresse n'est unique que là, deux comptes peuvent ajouter la même annonce à la main), puis
# les lignes écrites, identifiants générés compris (`overriding system value`) ; enfin les
# séquences.
apply_incr() {
  local d=$1 sql name key xcols scope cols seq value
  sql=$(mktemp)
  {
    echo "begin;"
    while IFS=$'\t' read -r name key xcols scope cols; do
      if [[ -s "$d/deleted/$name.txt" ]]; then
        echo "create temp table _d (h text primary key);"
        echo "\\copy _d from '$d/deleted/$name.txt'"
        echo "delete from $name x where $key in (select h from _d);"
        echo "drop table _d;"
      fi
      if [[ -s "$d/rows/$name.copy" ]]; then
        echo "create temp table _c as select ''::text as _key, $xcols from $name x with no data;"
        echo "\\copy _c from '$d/rows/$name.copy'"
        echo "delete from $name x where $key in (select _key from _c);"
        if [[ "$name" == public.opportunity ]]; then
          echo "delete from public.opportunity o using _c k where o.dedupe_hash = k.dedupe_hash"
          echo "   or (o.added_by is null and k.added_by is null and o.url = k.url);"
        fi
        echo "insert into $name ($cols) overriding system value select $cols from _c;"
        echo "drop table _c;"
      fi
    done <"$d/tables.tsv"
    while IFS=$'\t' read -r seq value; do
      [[ -n "${value:-}" ]] && echo "select setval('$seq', $value);"
    done <"$d/sequences.tsv"
    echo "commit;"
  } >"$sql"
  psql "$RESTORE_DB_URL" -Xq -v ON_ERROR_STOP=1 -f "$sql" >/dev/null
  rm -f "$sql"
}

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
if [[ -n "$FULL" ]]; then
  echo "▶ catalogue de la sauvegarde complète ($(grep '^taken_at=' "$FULL/meta.txt" 2>/dev/null || echo 'date inconnue'))"
  pg_restore --dbname="$RESTORE_DB_URL" --data-only --no-owner --exit-on-error \
    --schema=public --table=opportunity --table=opportunity_user "$FULL/kairo-data.dump"
fi
echo "▶ données (public, reseau)"
pg_restore --dbname="$RESTORE_DB_URL" --data-only --no-owner --exit-on-error "$DIR/kairo-data.dump"
if [[ -f "$DIR/catalogue-opportunity.copy" ]]; then
  # Les offres de la légère remplacent celles de la complète qui portent le même identifiant, la
  # même adresse ou la même empreinte (une offre dédoublonnée depuis). Rôle « replica » : ces
  # effacements ne cascadent pas.
  echo "▶ offres gardées par la sauvegarde légère"
  opp_cols=$(cat "$DIR/catalogue-opportunity.columns"); reading_cols=$(cat "$DIR/catalogue-opportunity_user.columns")
  psql "$RESTORE_DB_URL" -Xq -v ON_ERROR_STOP=1 <<SQL
begin;
create temp table kept_opportunity as select $opp_cols from public.opportunity with no data;
create temp table kept_reading as select $reading_cols from public.opportunity_user with no data;
\\copy kept_opportunity from '$DIR/catalogue-opportunity.copy'
\\copy kept_reading from '$DIR/catalogue-opportunity_user.copy'
delete from public.opportunity o using kept_opportunity k
 where o.id = k.id or o.url = k.url or o.dedupe_hash = k.dedupe_hash;
insert into public.opportunity ($opp_cols) select $opp_cols from kept_opportunity;
delete from public.opportunity_user u using kept_reading k
 where u.user_id = k.user_id and u.opportunity_id = k.opportunity_id;
insert into public.opportunity_user ($reading_cols) select $reading_cols from kept_reading;
-- Catalogue de la complète plus ancien (jusqu'à 30 j) : la légère a TOUTES les offres ajoutées
-- par un compte ; une offre privée de la complète absente de la légère appartenait à un compte
-- supprimé depuis (ne pas la ressusciter). Puis plus aucune ligne orpheline : les clés
-- étrangères n'ont pas été vérifiées (rôle « replica ») et le dump suivant les refuserait.
delete from public.opportunity o
 where o.added_by is not null and not exists (select 1 from kept_opportunity k where k.id = o.id);
delete from public.opportunity_user u
 where not exists (select 1 from public.opportunity o where o.id = u.opportunity_id)
    or not exists (select 1 from auth.users a where a.id = u.user_id);
update public.opportunity o set duplicate_of = null
 where o.duplicate_of is not null
   and not exists (select 1 from public.opportunity d where d.id = o.duplicate_of);
commit;
SQL
fi
for d in ${INCRS[@]+"${INCRS[@]}"}; do
  echo "▶ incrémentale $(meta "$d" name) ($(meta "$d" taken_at))"
  apply_incr "$d"
done
if (( ${#INCRS[@]} )); then
  # Comme après une légère : plus aucune ligne orpheline (catalogue de la base plus ancien).
  psql "$RESTORE_DB_URL" -Xq -v ON_ERROR_STOP=1 >/dev/null <<SQL
delete from public.opportunity_user u
 where not exists (select 1 from public.opportunity o where o.id = u.opportunity_id)
    or not exists (select 1 from auth.users a where a.id = u.user_id);
update public.opportunity o set duplicate_of = null
 where o.duplicate_of is not null
   and not exists (select 1 from public.opportunity d where d.id = o.duplicate_of);
SQL
fi
unset PGOPTIONS

FAIL=0
if (( ${#INCRS[@]} )); then
  # Contrôle sur la dernière incrémentale : tables entières, et le catalogue sur son périmètre
  # (offres gardées, scope.sql) — hors périmètre, il est celui de la base, plus ancien.
  last=${INCRS[${#INCRS[@]}-1]}
  checks=$(mktemp)
  {
    echo "\\i '$(cd "$(dirname "$0")" && pwd)/scope.sql'"
    awk -F'\t' -v q="'" 'FILENAME == ARGV[1] { scope[$1] = $4; next }
      { printf "select concat_ws(E%s\\t%s, %s%s%s, count(*)) from %s x where %s;\n", q, q, q, $1, q, $1, ($3 == "scope" ? scope[$1] : "true") }' \
      "$last/tables.tsv" "$last/manifest.tsv"
  } >"$checks"
  psql "$RESTORE_DB_URL" -XAtq -v ON_ERROR_STOP=1 -f "$checks" >"$checks.out"
  awk -F'\t' 'FILENAME == ARGV[1] { got[$1] = $2; next }
    { if (got[$1] != $2) { printf "   ✗ %s : %s restaurée(s), %s attendue(s)\n", $1, (got[$1] == "" ? "absente" : got[$1]), $2; bad = 1 } }
    END { exit bad }' "$checks.out" "$last/manifest.tsv" || FAIL=1
  rm -f "$checks" "$checks.out"
  (( FAIL == 0 )) || { echo "✗ restauration incomplète" >&2; exit 1; }
  echo "✅ restauration terminée : base + ${#INCRS[@]} incrémentale(s), chaque table correspond au manifeste ($(meta "$last" taken_at))"
  exit 0
fi
while IFS=$'\t' read -r table expected; do
  [[ -n "$table" ]] || continue
  actual=$(q "select count(*) from \"${table%%.*}\".\"${table#*.}\"" 2>/dev/null || echo "absente")
  # Catalogue remis depuis la complète : au moins les offres de la légère.
  if [[ -n "$FULL" && ( "$table" == public.opportunity || "$table" == public.opportunity_user ) && "$actual" =~ ^[0-9]+$ ]] \
    && (( actual >= expected )); then continue; fi
  [[ "$actual" == "$expected" ]] || { echo "   ✗ $table : $actual restaurée(s), $expected attendue(s)"; FAIL=1; }
done <"$DIR/manifest.tsv"
(( FAIL == 0 )) || { echo "✗ restauration incomplète" >&2; exit 1; }
echo "✅ restauration terminée : chaque table correspond au manifeste ($(grep '^taken_at=' "$DIR/meta.txt" 2>/dev/null || echo 'date inconnue'))"
