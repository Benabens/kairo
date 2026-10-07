-- =============================================================================
-- 031 — Plusieurs comptes, étape A2 : la lecture personnelle d'une offre (06/10/2026).
--       Contrat : docs/TENANCY.md § 4 et § 5.
--
-- ADDITIVE et compatible avec le code en prod. Le catalogue (`opportunity`) est
-- partagé ; ce qui dépend du lecteur — note, raison, verdict des règles de SON
-- profil, éligibilité, écarts, alerte envoyée — vit dans `opportunity_user`, une
-- ligne par (compte, offre). Pas de ligne = offre pas encore lue pour ce compte.
--
--   opportunity_user       la table ; les notes actuelles de Ben y sont recopiées ;
--   miroir de transition   tant que du code écrit encore la note dans `opportunity`
--                          (scraper et scripts d'avant ce chantier), un trigger la
--                          recopie ici pour Ben. Retiré par la 035 ;
--   my_opportunity         la vue que lit l'app : le catalogue visible + la lecture
--                          du compte connecté, sous les mêmes noms de colonnes.
--
-- Les EXIGENCES (`requirements`) restent dans le catalogue : elles sont lues dans
-- l'annonce, sans le profil — un fait de l'annonce, extrait une fois pour tous.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/031_opportunity_user_down.sql.
-- =============================================================================

create table if not exists public.opportunity_user (
  user_id        uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunity(id) on delete cascade,
  score          int check (score between 0 and 100),
  score_reason   text,
  score_version  text,
  rule_action    text,
  rule_flags     text[] not null default '{}',
  fit_verdict    text,
  fit_gaps       jsonb,
  skill_gaps     jsonb,
  fit_checked_at timestamptz,
  alerted_at     timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

comment on table public.opportunity_user is
  'Lecture personnelle d''une offre : note, verdict des règles du profil, éligibilité, alerte. Écrite par les workers (service_role) seulement.';
comment on column public.opportunity_user.rule_action is
  'Verdict des règles du profil de CE compte (drop = écartée). Indépendant du catalogue.';
comment on column public.opportunity_user.fit_checked_at is
  'Dernier calcul de l''éligibilité (fit.py) contre le profil de ce compte.';

-- Tris de l'app : meilleures notes d'un compte, offres à alerter, notes à refaire.
create index if not exists opportunity_user_score_idx   on public.opportunity_user (user_id, score desc nulls last);
create index if not exists opportunity_user_version_idx on public.opportunity_user (user_id, score_version);
create index if not exists opportunity_user_alert_idx   on public.opportunity_user (user_id, score desc) where alerted_at is null;
-- Cascade à la suppression d'une offre (purge des événements passés, dédoublonnage).
create index if not exists opportunity_user_opportunity_idx on public.opportunity_user (opportunity_id);

drop trigger if exists opportunity_user_touch on public.opportunity_user;
create trigger opportunity_user_touch before update on public.opportunity_user
  for each row execute function public.touch_updated_at();

-- Lecture par son compte ; aucune écriture hors service_role (pas de politique, droits retirés).
alter table public.opportunity_user enable row level security;
revoke all on public.opportunity_user from anon, authenticated;
grant select on public.opportunity_user to authenticated;
do $$
begin
  drop policy if exists opportunity_user_own_read on public.opportunity_user;
  create policy opportunity_user_own_read on public.opportunity_user for select to authenticated
    using (user_id = (select auth.uid()));
end $$;

-- -----------------------------------------------------------------------------
-- Reprise : les lectures de Ben, telles qu'elles sont dans `opportunity`.
-- Sans effet si les colonnes d'origine ont déjà été retirées (036).
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'opportunity' and column_name = 'score') then
    return;
  end if;
  execute $sql$
    insert into public.opportunity_user
      (user_id, opportunity_id, score, score_reason, score_version, rule_action, rule_flags,
       fit_verdict, fit_gaps, skill_gaps, fit_checked_at, alerted_at)
    select public.kairo_owner_id(), o.id, o.score, o.score_reason, o.score_version, o.rule_action, o.rule_flags,
           o.fit_verdict, o.fit_gaps, o.skill_gaps,
           case when o.fit_verdict is not null or o.fit_gaps is not null or o.skill_gaps is not null
                then o.requirements_checked_at end,
           o.alerted_at
    from public.opportunity o
    where (o.score is not null or o.score_reason is not null or o.score_version is not null
           or o.rule_action is not null or o.rule_flags <> '{}'
           or o.fit_verdict is not null or o.fit_gaps is not null or o.skill_gaps is not null
           or o.alerted_at is not null)
      and exists (select 1 from auth.users u where u.id = public.kairo_owner_id())
    on conflict (user_id, opportunity_id) do nothing
  $sql$;
end $$;

-- -----------------------------------------------------------------------------
-- TRANSITION (jusqu'à la 035) : miroir `opportunity` → `opportunity_user` de Ben.
-- security definer : l'app d'avant ce chantier insère une offre manuelle sous le
-- rôle authenticated, qui n'écrit pas `opportunity_user`. Borné au catalogue et aux
-- offres privées de Ben : l'offre privée d'un autre compte ne crée jamais de ligne.
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- La vue que lit l'app. security_invoker : la RLS d'`opportunity` (qui voit quelle
-- offre) et d'`opportunity_user` (ses lignes seulement) s'applique à l'appelant.
--
-- Elle répète la règle de visibilité de la politique `opportunity_read` (033) pour
-- le compte de la requête : un worker en service_role, que la RLS ne filtre pas, y
-- lit EXACTEMENT ce que voit le compte pour lequel il agit (en-tête x-kairo-user) —
-- jamais l'offre privée d'un autre, jamais une offre réservée au propriétaire. Les
-- deux écritures de la règle sont tenues égales par test_tenancy_db.py.
-- Sans compte (service_role sans en-tête, après la 035) : le catalogue ouvert, sans note.
-- -----------------------------------------------------------------------------
create or replace view public.my_opportunity
with (security_invoker = true) as
select
  o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url, o.description,
  o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline, o.starts_at, o.ends_at,
  o.scraped_at, o.dedupe_hash, o.deadline_llm_checked_at, o.requirements, o.requirements_checked_at,
  o.added_by, o.owner_only,
  ou.score, ou.score_reason, ou.score_version, ou.rule_action,
  coalesce(ou.rule_flags, '{}'::text[]) as rule_flags,  -- jamais NULL, comme la colonne d'origine
  ou.fit_verdict, ou.fit_gaps, ou.skill_gaps, ou.fit_checked_at, ou.alerted_at
from public.opportunity o
left join public.opportunity_user ou
  on ou.opportunity_id = o.id
 and ou.user_id = (select public.kairo_uid())
where o.added_by = (select public.kairo_uid())
   or (o.added_by is null
       and (not o.owner_only or (select public.kairo_uid()) = (select public.kairo_owner_id())));

revoke all on public.my_opportunity from anon, authenticated;
grant select on public.my_opportunity to authenticated, service_role;

comment on view public.my_opportunity is
  'Le catalogue visible du compte connecté + sa lecture personnelle (note, éligibilité). Lecture seule.';

notify pgrst, 'reload schema';
