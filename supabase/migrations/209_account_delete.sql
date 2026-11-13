-- 209 — Suppression RGPD d'un compte (13/11/2026), appelée uniquement par la route serveur
-- `/api/account/delete` sous la session du compte. Additive.
-- Toutes les suppressions sont bornées au user_id demandé (pg-safeupdate). Les tables du
-- Réseau (`owner_id`) et le reste partent par la cascade de `auth.users`.
-- Exception voulue au paywall : pas de `kairo_paywall_guard` ici. Effacer son compte reste
-- possible sans abonnement (droit à l'effacement) ; le paywall interdit d'écrire, pas de partir.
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

-- Fichiers : la base refuse de les effacer en SQL (déclencheur protect_objects_delete), la route
-- les retire par l'API Storage sous la session du compte. Les captures de l'exécuteur (050) ne
-- s'effaçaient pas par leur compte ; elles sont ses données (ce qu'il a saisi) : il peut
-- désormais les effacer, comme ses documents. Il ne peut toujours ni les écrire ni les modifier.
drop policy if exists apply_captures_self_delete on storage.objects;
create policy apply_captures_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'apply-captures'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
