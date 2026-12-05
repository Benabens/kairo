-- Plan des tables sauvegardées, une ligne par table, dans la table temporaire `_plan` :
--   name   key   xcols   scope   cols
-- name       `schema.nom` : public, reseau, auth.users, auth.identities (comme le manifeste)
-- key        empreinte de la clé primaire (16 hexadécimaux de md5), alias `x` ; la même expression
--            sur la prod, la restauration d'essai et la cible d'une reprise (fuseau UTC : PGTZ)
-- xcols      colonnes écrites (sans les générées, recalculées au chargement), alias `x`, dans
--            l'ordre de la table ; `cols` : les mêmes sans alias
-- scope      prédicat des lignes suivies : tout, sauf le catalogue (offres de `_scope`, scope.sql)
-- Une table sans clé primaire fait échouer la sauvegarde (clé vide) : aucune ne l'est au 05/12.
set client_min_messages = warning;
drop table if exists _plan;
create temp table _plan as
with t as (
  select c.oid, n.nspname, c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r'
    and (n.nspname in ('public', 'reseau') or (n.nspname = 'auth' and c.relname in ('users', 'identities')))
)
select format('%I.%I', t.nspname, t.relname) as name,
       coalesce((select format('left(md5(row(%s)::text), 16)',
                               string_agg(format('x.%I', a.attname), ', ' order by k.ord))
                 from pg_index i
                 cross join lateral unnest(i.indkey) with ordinality k(attnum, ord)
                 join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
                 where i.indrelid = t.oid and i.indisprimary), '') as key,
       (select string_agg(format('x.%I', attname), ', ' order by attnum)
        from pg_attribute
        where attrelid = t.oid and attnum > 0 and not attisdropped and attgenerated = '') as xcols,
       case format('%I.%I', t.nspname, t.relname)
         when 'public.opportunity' then 'x.id in (select id from _scope)'
         when 'public.opportunity_user' then 'x.opportunity_id in (select id from _scope)'
         else 'true'
       end as scope,
       (select string_agg(format('%I', attname), ', ' order by attnum)
        from pg_attribute
        where attrelid = t.oid and attnum > 0 and not attisdropped and attgenerated = '') as cols
from t;
do $$ begin
  if exists (select 1 from _plan where key = '') then
    raise exception 'table sans clé primaire : %', (select string_agg(name, ', ') from _plan where key = '');
  end if;
end $$;
