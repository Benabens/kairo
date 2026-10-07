-- Retour arrière de la 030 (après avoir annulé 034 → 031) : Kairo redevient mono-utilisateur.
-- PERTE : les candidatures, profils et offres privées des comptes autres que Ben ne sont
-- plus distinguables des siens une fois `user_id` / `added_by` retirés — les supprimer AVANT
-- (ou supprimer ces comptes : tout part en cascade).
drop trigger if exists opportunity_private on public.opportunity;
drop function if exists public.kairo_private_opportunity();
drop trigger if exists activity_inherit_user on public.activity;
drop trigger if exists application_event_inherit_user on public.application_event;
drop function if exists public.kairo_inherit_application_user();
drop trigger if exists application_fill_user on public.application;
drop trigger if exists profile_fill_user on public.profile;
drop function if exists public.kairo_fill_user_id();

alter table public.application       drop column if exists user_id;
alter table public.activity          drop column if exists user_id;
alter table public.application_event drop column if exists user_id;
alter table public.profile
  drop column if exists user_id,
  drop column if exists study_level,
  drop column if exists earliest_start,
  drop column if exists max_full_time_months,
  drop column if exists onboarded_at;
alter table public.opportunity
  drop column if exists added_by,
  drop column if exists owner_only;

create or replace function public.kairo_is_owner()
returns boolean
language sql
stable
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'abensur.benjamin@gmail.com'
$$;

revoke all on function public.kairo_is_owner() from public;
grant execute on function public.kairo_is_owner() to authenticated, anon, service_role;

drop function if exists public.kairo_uid();
drop function if exists public.kairo_owner_id();
notify pgrst, 'reload schema';
