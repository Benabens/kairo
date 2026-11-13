-- 209 — Suppression RGPD d'un compte (13/11/2026), appelée par la route serveur
-- `/api/account/delete` sous la session du compte, et par elle seule : elle porte le jeton
-- serveur du webhook (BILLING_RPC_SECRET, table billing_secret), qu'aucun navigateur n'a. Un appel
-- direct par l'API sauterait la résiliation Stripe et l'effacement des fichiers. Additive.
-- Toutes les suppressions sont bornées au user_id demandé (pg-safeupdate). Seules les tables dont
-- `user_id` pointe vers `auth.users` : `mail_gmail_revoke` (177) n'en a pas, exprès, pour qu'un
-- compte supprimé voie son accès Google retiré — le déclencheur de `mail_gmail` y met le jeton.
-- Les tables du Réseau (`owner_id`) et le reste partent par la cascade de `auth.users`.
-- Exception voulue au paywall : pas de `kairo_paywall_guard` ici. Effacer son compte reste
-- possible sans abonnement (droit à l'effacement) ; le paywall interdit d'écrire, pas de partir.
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
  -- La route efface les fichiers d'abord ; s'il en reste, on s'arrête avant d'effacer le compte.
  if exists (
    select 1 from storage.objects o
    where o.bucket_id in ('apply-documents', 'apply-captures', 'cv-adapted', 'interview-files')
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

-- Fichiers : la base refuse de les effacer en SQL (déclencheur protect_objects_delete), la route
-- les retire par l'API Storage sous la session du compte. Les captures de l'exécuteur (050) ne
-- s'effaçaient pas par leur compte ; elles sont ses données (ce qu'il a saisi) : il peut
-- désormais les effacer, comme ses documents. Il ne peut toujours ni les écrire ni les modifier.
drop policy if exists apply_captures_self_delete on storage.objects;
create policy apply_captures_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'apply-captures'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
