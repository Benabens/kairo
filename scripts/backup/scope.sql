-- Offres du catalogue que gardent la sauvegarde légère et les incrémentales (docs/BACKUP.md) :
-- toute offre qu'une clé étrangère vise (hors opportunity_user, calculée), lue dans le catalogue
-- système — une table ajoutée demain est prise sans retoucher ce fichier —, plus celles qu'un
-- compte a ajoutées à la main (rien à rescraper). Même règle que `dump.sh` (mode light), qui
-- l'écrit en ligne : sa transaction est en lecture seule, sans table temporaire.
--
-- Inclus par `incr.sh`, `verify.sh` (VERIFY_KEYS_OUT) et `restore.sh` : laisse la table
-- temporaire `_scope (id)`, que lisent les prédicats de `plan.sql`.
select coalesce(string_agg(format('select %I from %I.%I where %I is not null',
                                  a.attname, n.nspname, c.relname, a.attname), ' union '),
                'select null::uuid where false') as scope_refs
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
where k.contype = 'f' and k.confrelid = 'public.opportunity'::regclass
  and k.conrelid <> 'public.opportunity_user'::regclass and cardinality(k.conkey) = 1
\gset
set client_min_messages = warning;
drop table if exists _scope;
create temp table _scope as
  select id from public.opportunity where added_by is not null or id in (:scope_refs);
alter table _scope add primary key (id);
analyze _scope;
