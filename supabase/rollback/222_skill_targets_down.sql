-- Retour arrière de la 222 (cibles de compétences) : retire les colonnes de la cible, le bucket
-- (s'il est vide) et ses politiques, et remet la suppression de compte de la 209. Les fiches de
-- veille (221) restent ; leurs rôles, priorités, projets, sources, notes et captures sont perdus.
-- Les captures déposées sont à retirer d'abord par l'API Storage (la base refuse de les effacer).
drop policy if exists skill_post_images_self_select on storage.objects;
drop policy if exists skill_post_images_self_insert on storage.objects;
drop policy if exists skill_post_images_self_delete on storage.objects;
delete from storage.buckets where id = 'skill-post-images'
  and not exists (select 1 from storage.objects o where o.bucket_id = 'skill-post-images');
drop table if exists public.skill_post_image_inbox;
alter table public.skill_post drop constraint if exists skill_post_id_user;
drop index if exists public.skill_post_image_one;
alter table public.skill_post drop constraint if exists skill_post_image_check;
alter table public.skill_post drop column if exists image_sha256;
alter table public.skill_post drop column if exists image_bytes;
alter table public.skill_post drop column if exists image_mime;
alter table public.skill_post drop column if exists image_path;
alter table public.skill_post drop column if exists notes;
alter table public.skill_post drop column if exists sources;
alter table public.skill_post drop column if exists projects;
alter table public.skill_post drop column if exists skill_priority;
alter table public.skill_post drop column if exists role;
drop function if exists public.skill_post_sources_ok(jsonb);
drop function if exists public.skill_post_projects_ok(jsonb);
drop function if exists public.skill_post_priority_ok(jsonb);
-- Puis rejouer supabase/migrations/209_account_delete.sql (sa fonction, sans le bucket de plus).
notify pgrst, 'reload schema';
