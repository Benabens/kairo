-- Suppression RGPD d'un compte, appelée uniquement par la route serveur sous sa session.
-- Toutes les suppressions sont bornées au user_id demandé (pg-safeupdate).
create or replace function public.kairo_delete_own_account()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  t record;
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'authentication required'; end if;
  for t in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where c.relkind = 'r' and n.nspname in ('public', 'reseau')
    order by case when n.nspname = 'reseau' then 0 else 1 end, c.relname
  loop
    execute format('delete from %I.%I where user_id = $1', t.schema_name, t.table_name) using v_user;
  end loop;
  delete from auth.users where id = v_user;
end;
$$;

revoke all on function public.kairo_delete_own_account() from public, anon;
grant execute on function public.kairo_delete_own_account() to authenticated;
