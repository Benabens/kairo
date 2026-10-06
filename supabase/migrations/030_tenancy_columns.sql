-- =============================================================================
-- 030 — Plusieurs comptes, étape A1 : à qui appartient chaque ligne (06/10/2026).
--       Contrat : docs/TENANCY.md.
--
-- ADDITIVE et compatible avec le code en prod : aucune colonne retirée, aucune
-- politique changée ici (033), toute ligne existante est rattachée à Ben. Un code
-- qui écrit encore sans `user_id` continue de marcher (repli de transition, retiré
-- par la 035). Ré-exécutable. Retour arrière : supabase/rollback/030_tenancy_columns_down.sql.
--
--   kairo_owner_id()       l'identifiant du compte de Ben (contrat commun) ;
--   kairo_is_owner()       compare désormais l'IDENTIFIANT du compte, plus l'adresse
--                          du jeton : rien à voir avec la configuration de l'auth
--                          (changement d'adresse, fournisseur OAuth) ;
--   kairo_uid()            le compte de la requête : auth.uid(), ou — pour le seul
--                          rôle service_role — l'en-tête `x-kairo-user` (bypass de
--                          développement, workers qui agissent pour un compte) ;
--   user_id                sur application, activity, application_event, profile ;
--   opportunity.added_by   offre ajoutée à la main par un compte, visible de lui seul
--                          (null = catalogue partagé) ;
--   opportunity.owner_only offre du catalogue réservée au propriétaire (posé par le
--                          chantier 5 : sources interdites de rediffusion) ;
--   profile                niveau d'études, disponibilité, fin de l'accueil.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Qui est le propriétaire, qui fait la requête
-- -----------------------------------------------------------------------------
create or replace function public.kairo_owner_id()
returns uuid
language sql
immutable
set search_path = ''
as $$
  select '18142fb3-2c50-439b-b672-07f75ea2f332'::uuid
$$;
revoke all on function public.kairo_owner_id() from public, anon;
grant execute on function public.kairo_owner_id() to authenticated, service_role;

-- L'identifiant doit être celui du compte qui porte l'adresse de Ben : sinon on
-- rattacherait ses données à un autre compte. Base vide (répétition) : rien à vérifier.
do $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = 'abensur.benjamin@gmail.com' limit 1;
  if v_id is not null and v_id <> public.kairo_owner_id() then
    raise exception '030 : le compte de Ben a l''identifiant %, pas % — migration arrêtée', v_id, public.kairo_owner_id();
  end if;
end $$;

create or replace function public.kairo_is_owner()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.uid() = public.kairo_owner_id(), false)
$$;
-- anon n'a aucune politique qui l'appelle : le droit accordé par la 014 est retiré.
revoke all on function public.kairo_is_owner() from public, anon;
grant execute on function public.kairo_is_owner() to authenticated, service_role;

-- TRANSITION (jusqu'à la 035) : service_role sans en-tête agit pour le propriétaire,
-- comme le bypass de développement et les scripts d'avant ce chantier.
create or replace function public.kairo_uid()
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.uid(),
    case when (auth.jwt() ->> 'role') = 'service_role' then
      coalesce(
        nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-kairo-user', '')::uuid,
        public.kairo_owner_id())
    end)
$$;
revoke all on function public.kairo_uid() from public, anon;
grant execute on function public.kairo_uid() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- user_id : candidatures, journal, étapes, profil
-- -----------------------------------------------------------------------------
alter table public.application       add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.activity          add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.application_event add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.profile           add column if not exists user_id uuid references auth.users(id) on delete cascade;

update public.application       set user_id = public.kairo_owner_id() where user_id is null;
update public.activity          set user_id = public.kairo_owner_id() where user_id is null;
update public.application_event set user_id = public.kairo_owner_id() where user_id is null;
update public.profile           set user_id = public.kairo_owner_id() where user_id is null;

alter table public.application       alter column user_id set default public.kairo_uid(), alter column user_id set not null;
alter table public.activity          alter column user_id set default public.kairo_uid(), alter column user_id set not null;
alter table public.application_event alter column user_id set default public.kairo_uid(), alter column user_id set not null;
alter table public.profile           alter column user_id set default public.kairo_uid(), alter column user_id set not null;

-- Une candidature par compte et par offre ; l'ancienne unicité (une par offre, tous
-- comptes confondus) reste jusqu'à la 035.
create unique index if not exists application_user_opportunity_key on public.application (user_id, opportunity_id);
create index if not exists application_user_status_idx on public.application (user_id, status);
create index if not exists activity_user_idx           on public.activity (user_id, created_at desc);
create index if not exists application_event_user_idx  on public.application_event (user_id, occurred_at desc);
create unique index if not exists profile_user_key     on public.profile (user_id);

-- TRANSITION (jusqu'à la 035) : une ligne écrite sans compte connu revient à Ben.
create or replace function public.kairo_fill_user_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is null then
    new.user_id := coalesce(public.kairo_uid(), public.kairo_owner_id());
  end if;
  return new;
end $$;

drop trigger if exists application_fill_user on public.application;
create trigger application_fill_user before insert on public.application
  for each row execute function public.kairo_fill_user_id();
drop trigger if exists profile_fill_user on public.profile;
create trigger profile_fill_user before insert on public.profile
  for each row execute function public.kairo_fill_user_id();

-- PERMANENT : une note de journal ou une étape appartient au compte de SA candidature,
-- quoi qu'envoie l'appelant. Candidature d'un autre compte → invisible sous la RLS →
-- user_id null → insertion refusée par le NOT NULL.
create or replace function public.kairo_inherit_application_user()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.user_id := (select a.user_id from public.application a where a.id = new.application_id);
  return new;
end $$;

drop trigger if exists activity_inherit_user on public.activity;
create trigger activity_inherit_user before insert or update of application_id, user_id on public.activity
  for each row execute function public.kairo_inherit_application_user();
drop trigger if exists application_event_inherit_user on public.application_event;
create trigger application_event_inherit_user before insert or update of application_id, user_id on public.application_event
  for each row execute function public.kairo_inherit_application_user();

-- -----------------------------------------------------------------------------
-- Catalogue partagé, offres privées
-- -----------------------------------------------------------------------------
alter table public.opportunity add column if not exists added_by   uuid references auth.users(id) on delete cascade;
alter table public.opportunity add column if not exists owner_only boolean not null default false;

comment on column public.opportunity.added_by is
  'Compte qui a ajouté l''offre à la main : visible de lui seul. NULL = catalogue partagé.';
comment on column public.opportunity.owner_only is
  'Offre du catalogue réservée au propriétaire (source interdite de rediffusion).';

-- Les ajouts manuels de Ben deviennent ses offres privées, empreinte préfixée comme
-- toute offre privée (voir le trigger plus bas) : l'ingestion ne les rapproche plus d'une
-- annonce scrapée, qui crée désormais sa propre offre dans le catalogue.
update public.opportunity
   set added_by = public.kairo_owner_id(),
       dedupe_hash = case when starts_with(dedupe_hash, 'manual:') then dedupe_hash
                          else 'manual:' || public.kairo_owner_id()::text || ':' || dedupe_hash end
 where source = 'custom:manual' and added_by is null;

create index if not exists opportunity_added_by_idx on public.opportunity (added_by) where added_by is not null;

-- PERMANENT : une offre écrite par un compte est TOUJOURS privée — un compte n'écrit
-- jamais dans le catalogue. service_role (ingestion) n'est pas concerné.
--   added_by     forcé au compte ; ne change plus ensuite ;
--   owner_only   toujours faux sur une offre privée ;
--   dedupe_hash  toujours préfixé « manual:<compte>: ». L'empreinte d'une offre du
--                catalogue se devine (titre + entreprise + lieu) : sans ce préfixe, un
--                compte pourrait la réserver d'avance — l'ingestion mettrait alors à jour
--                SON offre privée, et l'annonce n'apparaîtrait jamais aux autres.
create or replace function public.kairo_private_opportunity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.added_by := old.added_by;
    new.dedupe_hash := old.dedupe_hash;
  else
    new.added_by := v_uid;
    if new.dedupe_hash is null or not starts_with(new.dedupe_hash, 'manual:' || v_uid::text || ':') then
      new.dedupe_hash := 'manual:' || v_uid::text || ':' || coalesce(new.dedupe_hash, gen_random_uuid()::text);
    end if;
  end if;
  new.owner_only := false;
  return new;
end $$;

drop trigger if exists opportunity_private on public.opportunity;
create trigger opportunity_private before insert or update on public.opportunity
  for each row execute function public.kairo_private_opportunity();

-- -----------------------------------------------------------------------------
-- Profil : ce que demande l'accueil d'un nouveau compte
-- -----------------------------------------------------------------------------
alter table public.profile add column if not exists study_level          text;
alter table public.profile add column if not exists earliest_start       text;
alter table public.profile add column if not exists max_full_time_months int;
alter table public.profile add column if not exists onboarded_at         timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profile_study_level_check') then
    alter table public.profile add constraint profile_study_level_check
      check (study_level is null or study_level in ('highschool', 'bsc', 'bsc_final', 'msc', 'phd'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profile_earliest_start_check') then
    alter table public.profile add constraint profile_earliest_start_check
      check (earliest_start is null or earliest_start ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profile_max_months_check') then
    alter table public.profile add constraint profile_max_months_check
      check (max_full_time_months is null or max_full_time_months between 1 and 24);
  end if;
end $$;

comment on column public.profile.study_level is
  'Niveau d''études (échelle de scraper/fit.py) : highschool | bsc | bsc_final | msc | phd.';
comment on column public.profile.earliest_start is
  'Début possible au plus tôt, AAAA-MM (même format que me.yaml availability.earliest_start).';
comment on column public.profile.onboarded_at is
  'Fin de l''accueil du nouveau compte. NULL = profil de recherche incomplet : pas de notation.';

-- Le profil de Ben existe et sert depuis le premier jour.
update public.profile set onboarded_at = created_at
 where user_id = public.kairo_owner_id() and onboarded_at is null;

notify pgrst, 'reload schema';
