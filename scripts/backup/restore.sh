#!/usr/bin/env bash
# Restauration RÉELLE d'une sauvegarde Kairo dans un projet Supabase (reprise après sinistre).
#
#   RESTORE_DB_URL=postgresql://… scripts/backup/restore.sh <dossier déchiffré> --confirm <hôte> [--catalogue <dossier complet>]
#
# Sauvegarde LÉGÈRE (meta.txt : mode=light, docs/BACKUP.md § Complète et légère) : le catalogue
# n'y a que les offres dont dépend une autre table, et leurs lectures. `--catalogue` remet d'abord
# tout le catalogue de la dernière sauvegarde COMPLÈTE (déchiffrée à part), puis les offres de la
# légère par-dessus (plus récentes). Sans lui, le scraper remplit le catalogue au prochain passage.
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

DIR=${1:?usage : restore.sh <dossier> --confirm <hôte> [--catalogue <dossier complet>]}
[[ "${2:-}" == "--confirm" && -n "${3:-}" ]] || { echo "usage : restore.sh <dossier> --confirm <hôte de la base cible> [--catalogue <dossier complet>]" >&2; exit 2; }
FULL=""
if [[ -n "${4:-}" ]]; then
  [[ "$4" == "--catalogue" && -s "${5:-}/kairo-data.dump" ]] || { echo "✗ --catalogue <dossier d'une sauvegarde complète déchiffrée>" >&2; exit 2; }
  FULL=$5
fi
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
unset PGOPTIONS

FAIL=0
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
