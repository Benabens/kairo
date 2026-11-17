-- =============================================================================
-- 222 — Leviers › Veille : les fiches « cibles de compétences » (17/11/2026, brief Cowork
-- « leviers-veille », plan `docs/plans/leviers-veille.md`).
--
-- Une fiche de veille (`skill_post`, 221) peut désormais être une CIBLE : « ce que je viserais
-- pour devenir <rôle> » (un post LinkedIn, une roadmap). Elle garde tout ce qu'une fiche a
-- (résumé, compétences citées, auteur, lien, date) et gagne :
--   role            le rôle visé (« Forward Deployed Engineer ») ; une fiche avec un rôle = une cible ;
--   skill_priority  la priorité de chaque compétence citée : {« Python » : "core" | "useful" | "bonus"} ;
--   projects        les projets à faire : [{title, detail?, done}], cochables ;
--   sources         d'autres sources : [{url https, title?, author?}] (le lien du post reste `source_url`) ;
--   notes           les notes de la personne ;
--   image_*         la capture du post, dans le bucket PRIVÉ `skill-post-images`, au chemin imposé
--                   `<compte>/<fiche>.<jpg|png|webp>`. La ligne d'abord, l'image ensuite : le
--                   stockage n'admet un objet qu'au chemin d'une fiche du compte (comme les
--                   captures d'entretien, 142), donc le plafond des fiches plafonne les images
--                   (2 000 × 5 Mo). Lecture par URL signée courte, jamais d'URL publique.
--
-- skill_post_image_inbox : la capture qu'un assistant (MCP) a envoyée, en attente. Le MCP en ligne
-- n'a AUCUN droit sur Storage (rôle `kairo_mcp`, 187, mcp/docs/s3.md — choix de sécurité gardé) :
-- il dépose les octets ici, par PostgREST ; l'app, sous la session du compte, les range dans le
-- bucket à l'ouverture de Leviers › Veille puis efface la ligne. Une capture en attente par fiche,
-- 4 Mo au plus, 20 en attente au plus par compte (la base ne sert jamais d'entrepôt d'images).
--
-- Formes vérifiées par la base (fonctions immuables ci-dessous), pas seulement par l'app et le MCP.
-- CONFIDENTIALITÉ : inchangée (RLS au compte + paywall de la 221 ; paywall du stockage, 140).
-- La suppression de compte (209) efface aussi ce bucket : sa fonction est reprise ici telle
-- qu'elle est en prod, avec le bucket de plus dans la liste.
--
-- Suppose : 142 (interview_row_cap), 209, 221. ADDITIVE : des colonnes nullables ou à défaut, une
-- table d'attente, un bucket et ses trois politiques.
-- Le code en prod avant elle n'en lit rien. Rejouable.
-- Retour arrière : supabase/rollback/222_skill_targets_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Formes
-- -----------------------------------------------------------------------------
create or replace function public.skill_post_priority_ok(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
     and (select count(*) from jsonb_object_keys(p)) <= 40
     and not exists (
       select 1 from jsonb_each(p) e
       where btrim(e.key) = '' or char_length(e.key) > 60
          or jsonb_typeof(e.value) <> 'string'
          or (e.value #>> '{}') not in ('core', 'useful', 'bonus')
     )
$$;

create or replace function public.skill_post_projects_ok(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 30
     and not exists (
       select 1 from jsonb_array_elements(p) x
       where jsonb_typeof(x) <> 'object'
          or jsonb_typeof(x -> 'title') is distinct from 'string'
          or btrim(x ->> 'title') = '' or char_length(x ->> 'title') > 200
          or (x ? 'detail' and (jsonb_typeof(x -> 'detail') <> 'string' or char_length(x ->> 'detail') > 500))
          or jsonb_typeof(x -> 'done') is distinct from 'boolean'
          or exists (select 1 from jsonb_object_keys(x) k where k not in ('title', 'detail', 'done'))
     )
$$;

create or replace function public.skill_post_sources_ok(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 10
     and not exists (
       select 1 from jsonb_array_elements(p) x
       where jsonb_typeof(x) <> 'object'
          or jsonb_typeof(x -> 'url') is distinct from 'string'
          or (x ->> 'url') !~ '^https://' or char_length(x ->> 'url') > 2000
          or (x ? 'title' and (jsonb_typeof(x -> 'title') <> 'string' or btrim(x ->> 'title') = '' or char_length(x ->> 'title') > 200))
          or (x ? 'author' and (jsonb_typeof(x -> 'author') <> 'string' or btrim(x ->> 'author') = '' or char_length(x ->> 'author') > 200))
          or exists (select 1 from jsonb_object_keys(x) k where k not in ('url', 'title', 'author'))
     )
$$;

revoke all on function public.skill_post_priority_ok(jsonb) from public, anon;
revoke all on function public.skill_post_projects_ok(jsonb) from public, anon;
revoke all on function public.skill_post_sources_ok(jsonb) from public, anon;
grant execute on function public.skill_post_priority_ok(jsonb) to authenticated, service_role;
grant execute on function public.skill_post_projects_ok(jsonb) to authenticated, service_role;
grant execute on function public.skill_post_sources_ok(jsonb) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Colonnes
-- -----------------------------------------------------------------------------
alter table public.skill_post add column if not exists role text
  constraint skill_post_role_check check (role is null or (btrim(role) <> '' and char_length(role) <= 120));
alter table public.skill_post add column if not exists skill_priority jsonb not null default '{}'::jsonb
  constraint skill_post_priority_check check (public.skill_post_priority_ok(skill_priority));
alter table public.skill_post add column if not exists projects jsonb not null default '[]'::jsonb
  constraint skill_post_projects_check check (public.skill_post_projects_ok(projects));
alter table public.skill_post add column if not exists sources jsonb not null default '[]'::jsonb
  constraint skill_post_sources_check check (public.skill_post_sources_ok(sources));
alter table public.skill_post add column if not exists notes text
  constraint skill_post_notes_check check (notes is null or char_length(notes) <= 2000);
alter table public.skill_post add column if not exists image_path text;
alter table public.skill_post add column if not exists image_mime text
  constraint skill_post_image_mime_check check (image_mime is null or image_mime in ('image/jpeg', 'image/png', 'image/webp'));
alter table public.skill_post add column if not exists image_bytes int
  constraint skill_post_image_bytes_check check (image_bytes is null or image_bytes between 1 and 5242880);
-- L'empreinte des octets que la fiche attend (posée par le MCP) : l'app ne range une capture en
-- attente que si ses octets sont CEUX-LÀ (une capture annulée ou remplacée ne revient jamais).
alter table public.skill_post add column if not exists image_sha256 text
  constraint skill_post_image_sha256_check check (image_sha256 is null or (image_path is not null and image_sha256 ~ '^[0-9a-f]{64}$'));

-- La capture : les trois champs ensemble, au seul chemin de la fiche.
alter table public.skill_post drop constraint if exists skill_post_image_check;
alter table public.skill_post add constraint skill_post_image_check check (
  (image_path is null and image_mime is null and image_bytes is null)
  or (image_mime is not null and image_bytes is not null
      and image_path = user_id::text || '/' || id::text || '.'
                       || case image_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end)
);
create unique index if not exists skill_post_image_one on public.skill_post (image_path) where image_path is not null;

comment on column public.skill_post.image_sha256 is 'SHA-256 de la capture attendue (222) : une capture en attente aux autres octets est jetée.';
comment on column public.skill_post.role is 'Rôle visé (222) : une fiche avec un rôle est une cible de compétences.';
comment on column public.skill_post.skill_priority is 'Priorité de chaque compétence citée (222) : core | useful | bonus, par libellé.';
comment on column public.skill_post.projects is 'Projets à faire (222) : [{title, detail?, done}].';
comment on column public.skill_post.sources is 'Sources de plus (222) : [{url https, title?, author?}] ; le lien du post reste source_url.';
comment on column public.skill_post.image_path is 'Capture du post (222), bucket privé skill-post-images, chemin <compte>/<fiche>.<ext>.';

-- -----------------------------------------------------------------------------
-- Le bucket des captures
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('skill-post-images', 'skill-post-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists skill_post_images_self_select on storage.objects;
drop policy if exists skill_post_images_self_insert on storage.objects;
drop policy if exists skill_post_images_self_delete on storage.objects;

create policy skill_post_images_self_select on storage.objects for select to authenticated
  using (bucket_id = 'skill-post-images'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Déposer : seulement au chemin d'une fiche du compte. Pas de mise à jour : une capture se
-- retire puis se redépose.
create policy skill_post_images_self_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'skill-post-images'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and exists (select 1 from public.skill_post p
                          where p.image_path = objects.name and p.user_id = (select auth.uid())));
create policy skill_post_images_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'skill-post-images'
         and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- Les captures en attente (envoyées par le MCP, rangées par l'app)
-- -----------------------------------------------------------------------------
alter table public.skill_post drop constraint if exists skill_post_id_user;
alter table public.skill_post add constraint skill_post_id_user unique (id, user_id);

create table if not exists public.skill_post_image_inbox (
  post_id     uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mime        text not null constraint skill_post_image_inbox_mime_check
              check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes       int not null constraint skill_post_image_inbox_bytes_check check (bytes between 1 and 4194304),
  data        bytea not null,
  sha256      text not null constraint skill_post_image_inbox_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  constraint skill_post_image_inbox_size check (octet_length(data) = bytes),
  constraint skill_post_image_inbox_post_fkey foreign key (post_id, user_id)
    references public.skill_post (id, user_id) on delete cascade
);

create index if not exists skill_post_image_inbox_user on public.skill_post_image_inbox (user_id);

alter table public.skill_post_image_inbox enable row level security;
drop policy if exists skill_post_image_inbox_own on public.skill_post_image_inbox;
create policy skill_post_image_inbox_own on public.skill_post_image_inbox for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists paywall on public.skill_post_image_inbox;
create policy paywall on public.skill_post_image_inbox as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.skill_post_image_inbox from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.skill_post_image_inbox to authenticated;

drop trigger if exists skill_post_image_inbox_cap on public.skill_post_image_inbox;
create trigger skill_post_image_inbox_cap before insert on public.skill_post_image_inbox
  for each row execute function public.interview_row_cap('20');

-- -----------------------------------------------------------------------------
-- Suppression de compte (209) : le bucket de plus. Corps repris de la 209 (en prod), seule la
-- liste des buckets change.
-- -----------------------------------------------------------------------------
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


notify pgrst, 'reload schema';
