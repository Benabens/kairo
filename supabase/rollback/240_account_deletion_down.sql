-- Retour de la 240 : remet `kairo_delete_own_account` de la 222 (corps complet), retire la variante
-- du propriétaire, ses politiques Storage et le journal.
drop policy if exists owner_deletion_select on storage.objects;
drop policy if exists owner_deletion_delete on storage.objects;
drop function if exists public.kairo_delete_account_as_owner(uuid, text);
drop function if exists public.kairo_owner_deleting(text);
drop function if exists public.kairo_owner_delete_begin(uuid, text);

create or replace function public.kairo_delete_own_account(p_secret text)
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
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'account delete: jeton invalide';
  end if;
  if v_user = public.kairo_owner_id() then
    raise exception 'account delete: le compte propriétaire ne se supprime pas ici';
  end if;
  if exists (
    select 1 from storage.objects o
    where o.bucket_id in ('apply-documents', 'apply-captures', 'cv-adapted', 'interview-files', 'skill-post-images')
      and (storage.foldername(o.name))[1] = v_user::text
  ) then
    raise exception 'account delete: des fichiers du compte restent';
  end if;
  for t in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped
    where c.relkind = 'r' and n.nspname in ('public', 'reseau')
      and exists (
        select 1 from pg_constraint k
        where k.conrelid = c.oid and k.contype = 'f' and k.confrelid = 'auth.users'::regclass
          and a.attnum = any (k.conkey)
      )
    order by case when n.nspname = 'reseau' then 0 else 1 end, c.relname
  loop
    execute format('delete from %I.%I where user_id = $1', t.schema_name, t.table_name) using v_user;
  end loop;
  delete from auth.users where id = v_user;
end;
$$;
revoke all on function public.kairo_delete_own_account(text) from public, anon;
grant execute on function public.kairo_delete_own_account(text) to authenticated;

drop function if exists public.kairo_account_erase(uuid);
drop table if exists public.account_deletion;

notify pgrst, 'reload schema';

delete from public.rate_limit_rule where scope = 'support';
