-- 240 — Suppression d'un compte par le propriétaire (page admin) + journal des suppressions
-- (chantier compte-legal, 05/12/2026). Additive : une table, quatre fonctions, deux politiques
-- Storage ; `kairo_delete_own_account` (209/222) garde sa signature et son comportement, elle note
-- seulement la suppression dans le journal. Retour : supabase/rollback/240_account_deletion_down.sql.
--
-- Pourquoi : la page admin (chantier admin-backoffice) doit pouvoir supprimer un compte à la demande
-- de la personne, depuis la session du propriétaire, sans service-role sur Vercel. Les fichiers d'un
-- compte ne s'effacent que par l'API Storage, sous une identité qui peut les lister et les effacer :
-- le propriétaire n'en a PAS le droit en temps normal. `kairo_owner_delete_begin` ouvre une fenêtre
-- de 15 minutes, pour CE compte seulement ; les deux politiques Storage ne valent que dans cette
-- fenêtre. Le propriétaire ne lit jamais les fichiers d'un compte qu'il ne supprime pas.

-- Journal : une ligne par compte supprimé (ou en cours). `account_id`, pas `user_id`, et pas de clé
-- étrangère vers auth.users : la ligne survit au compte et n'est pas une donnée du compte (ni exportée,
-- ni effacée avec lui). Aucune donnée personnelle (ni adresse, ni nom) : l'identifiant ne désigne
-- plus personne une fois le compte effacé.
create table if not exists public.account_deletion (
  account_id uuid primary key,
  actor text not null check (actor in ('self', 'owner')),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.account_deletion enable row level security;
-- Aucun droit pour anon / authenticated : lu par les fonctions ci-dessous (et l'admin par ses RPC).
revoke all on public.account_deletion from public, anon, authenticated;

-- Effacement des données et du compte : corps repris de la 222 (en prod), sans les contrôles, qui
-- restent dans chaque appelant. Jamais appelable par l'API.
create or replace function public.kairo_account_erase(p_user uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  t record;
begin
  if p_user is null or p_user = public.kairo_owner_id() then
    raise exception 'account delete: compte refusé';
  end if;
  -- Les fichiers partent d'abord par l'API Storage ; s'il en reste, on s'arrête avant le compte.
  if exists (
    select 1 from storage.objects o
    where o.bucket_id in ('apply-documents', 'apply-captures', 'cv-adapted', 'interview-files', 'skill-post-images')
      and (storage.foldername(o.name))[1] = p_user::text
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
    execute format('delete from %I.%I where user_id = $1', t.schema_name, t.table_name) using p_user;
  end loop;
  delete from auth.users where id = p_user;
  update public.account_deletion set finished_at = now() where account_id = p_user;
end;
$$;
revoke all on function public.kairo_account_erase(uuid) from public, anon, authenticated;

-- Par soi-même (route /api/account/delete) : mêmes contrôles qu'avant, plus la ligne du journal.
create or replace function public.kairo_delete_own_account(p_secret text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'authentication required'; end if;
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'account delete: jeton invalide';
  end if;
  if v_user = public.kairo_owner_id() then
    raise exception 'account delete: le compte propriétaire ne se supprime pas ici';
  end if;
  insert into public.account_deletion (account_id, actor) values (v_user, 'self')
    on conflict (account_id) do update set actor = 'self', started_at = now(), finished_at = null;
  perform public.kairo_account_erase(v_user);
end;
$$;
revoke all on function public.kairo_delete_own_account(text) from public, anon;
grant execute on function public.kairo_delete_own_account(text) to authenticated;

-- Par le propriétaire, étape 1 : ouvre la fenêtre de 15 minutes pour CE compte et rend ce qu'il faut
-- à la route pour résilier chez Stripe et écrire l'e-mail de confirmation.
create or replace function public.kairo_owner_delete_begin(p_user uuid, p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text;
  v_sub record;
begin
  if not public.kairo_is_owner() then raise exception 'account delete: réservé au propriétaire'; end if;
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'account delete: jeton invalide';
  end if;
  if p_user is null or p_user = public.kairo_owner_id() then
    raise exception 'account delete: le compte propriétaire ne se supprime pas ici';
  end if;
  select email into v_email from auth.users where id = p_user;
  if not found then raise exception 'account delete: compte introuvable'; end if;
  select stripe_customer_id, stripe_subscription_id, status into v_sub
    from public.subscription where user_id = p_user;
  insert into public.account_deletion (account_id, actor) values (p_user, 'owner')
    on conflict (account_id) do update set actor = 'owner', started_at = now(), finished_at = null;
  return jsonb_build_object(
    'email', v_email,
    'stripe_customer_id', v_sub.stripe_customer_id,
    'stripe_subscription_id', v_sub.stripe_subscription_id,
    'status', coalesce(v_sub.status, 'none')
  );
end;
$$;
revoke all on function public.kairo_owner_delete_begin(uuid, text) from public, anon;
grant execute on function public.kairo_owner_delete_begin(uuid, text) to authenticated;

-- Le propriétaire supprime-t-il CE compte en ce moment ? (fenêtre de 15 minutes, non terminée)
-- Lu par les politiques Storage ci-dessous ; security definer : le journal n'est lisible par personne.
create or replace function public.kairo_owner_deleting(p_folder text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.kairo_is_owner() and exists (
    select 1 from public.account_deletion d
    where d.account_id::text = p_folder and d.actor = 'owner' and d.finished_at is null
      and d.started_at > now() - interval '15 minutes'
  );
$$;
revoke all on function public.kairo_owner_deleting(text) from public, anon;
grant execute on function public.kairo_owner_deleting(text) to authenticated;

-- Par le propriétaire, étape 2 (après Stripe et les fichiers) : données et compte.
create or replace function public.kairo_delete_account_as_owner(p_user uuid, p_secret text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.kairo_is_owner() then raise exception 'account delete: réservé au propriétaire'; end if;
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'account delete: jeton invalide';
  end if;
  if not public.kairo_owner_deleting(p_user::text) then
    raise exception 'account delete: suppression non commencée ou expirée';
  end if;
  perform public.kairo_account_erase(p_user);
end;
$$;
revoke all on function public.kairo_delete_account_as_owner(uuid, text) from public, anon;
grant execute on function public.kairo_delete_account_as_owner(uuid, text) to authenticated;

-- Fichiers : le propriétaire liste et efface ceux du compte qu'il supprime, dans la fenêtre seulement
-- (l'effacement par l'API Storage relit les lignes : il faut lire ET effacer).
drop policy if exists owner_deletion_select on storage.objects;
create policy owner_deletion_select on storage.objects for select to authenticated
  using (bucket_id in ('apply-documents', 'apply-captures', 'cv-adapted', 'interview-files', 'skill-post-images')
         and (select public.kairo_is_owner())
         and public.kairo_owner_deleting((storage.foldername(name))[1]));
drop policy if exists owner_deletion_delete on storage.objects;
create policy owner_deletion_delete on storage.objects for delete to authenticated
  using (bucket_id in ('apply-documents', 'apply-captures', 'cv-adapted', 'interview-files', 'skill-post-images')
         and (select public.kairo_is_owner())
         and public.kairo_owner_deleting((storage.foldername(name))[1]));

-- « Un souci, une idée ? » (formulaire de support de l'app) : cinq messages par heure et par compte.
insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('support', 5, 3600, 'Message au support (« Un souci, une idée ? »)')
on conflict (scope) do nothing;

notify pgrst, 'reload schema';
