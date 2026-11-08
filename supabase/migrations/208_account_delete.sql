-- Suppression RGPD d'un compte, appelée uniquement par la route serveur service-role.
-- Toutes les suppressions sont bornées au user_id demandé (pg-safeupdate).
create or replace function public.kairo_delete_account_data(p_user uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  t record;
begin
  if p_user is null then raise exception 'user required'; end if;
  for t in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where c.relkind = 'r' and n.nspname in ('public', 'reseau')
    order by case when n.nspname = 'reseau' then 0 else 1 end, c.relname
  loop
    execute format('delete from %I.%I where user_id = $1', t.schema_name, t.table_name) using p_user;
  end loop;
end;
$$;

revoke all on function public.kairo_delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.kairo_delete_account_data(uuid) to service_role;
