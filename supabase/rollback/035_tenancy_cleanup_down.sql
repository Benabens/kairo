-- Retour arrière de la 035 : remet les replis de transition (code d'avant ce chantier).
-- ÉCHOUE si deux comptes suivent déjà la même offre, ou si une offre privée porte la même
-- URL qu'une offre du catalogue : dans ce cas l'unicité d'avant n'est plus vraie, et le
-- code d'avant ne doit pas revenir.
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

create or replace function public.kairo_mirror_legacy_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.added_by is not null and new.added_by <> public.kairo_owner_id() then
    return null;
  end if;
  if tg_op = 'UPDATE'
     and new.score         is not distinct from old.score
     and new.score_reason  is not distinct from old.score_reason
     and new.score_version is not distinct from old.score_version
     and new.rule_action   is not distinct from old.rule_action
     and new.rule_flags    is not distinct from old.rule_flags
     and new.fit_verdict   is not distinct from old.fit_verdict
     and new.fit_gaps      is not distinct from old.fit_gaps
     and new.skill_gaps    is not distinct from old.skill_gaps
     and new.alerted_at    is not distinct from old.alerted_at then
    return null;
  end if;
  if tg_op = 'INSERT'
     and new.score is null and new.score_reason is null and new.score_version is null
     and new.rule_action is null and new.rule_flags = '{}'
     and new.fit_verdict is null and new.fit_gaps is null and new.skill_gaps is null
     and new.alerted_at is null then
    return null;
  end if;
  if not exists (select 1 from auth.users u where u.id = public.kairo_owner_id()) then
    return null;  -- base de répétition sans le compte de Ben
  end if;
  insert into public.opportunity_user as ou
    (user_id, opportunity_id, score, score_reason, score_version, rule_action, rule_flags,
     fit_verdict, fit_gaps, skill_gaps, fit_checked_at, alerted_at)
  values
    (public.kairo_owner_id(), new.id, new.score, new.score_reason, new.score_version, new.rule_action, new.rule_flags,
     new.fit_verdict, new.fit_gaps, new.skill_gaps,
     case when new.fit_verdict is not null or new.fit_gaps is not null or new.skill_gaps is not null
          then new.requirements_checked_at end,
     new.alerted_at)
  on conflict (user_id, opportunity_id) do update set
    score = excluded.score, score_reason = excluded.score_reason, score_version = excluded.score_version,
    rule_action = excluded.rule_action, rule_flags = excluded.rule_flags,
    fit_verdict = excluded.fit_verdict, fit_gaps = excluded.fit_gaps, skill_gaps = excluded.skill_gaps,
    fit_checked_at = coalesce(excluded.fit_checked_at, ou.fit_checked_at),
    alerted_at = excluded.alerted_at;
  return null;
end $$;
revoke all on function public.kairo_mirror_legacy_personal() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'opportunity' and column_name = 'score') then
    drop trigger if exists opportunity_mirror_legacy_personal on public.opportunity;
    create trigger opportunity_mirror_legacy_personal after insert or update on public.opportunity
      for each row execute function public.kairo_mirror_legacy_personal();
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'application_opportunity_id_key') then
    alter table public.application add constraint application_opportunity_id_key unique (opportunity_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'opportunity_url_key') then
    alter table public.opportunity add constraint opportunity_url_key unique (url);
  end if;
end $$;
drop index if exists public.opportunity_catalog_url_key;
-- Le code d'avant lit la note dans `opportunity` : la lecture redevient entière. À ne faire
-- que s'il n'existe AUCUN autre compte que celui de Ben (ils liraient ses notes).
grant select on public.opportunity to authenticated;
notify pgrst, 'reload schema';
