-- =============================================================================
-- 185 — Leviers, par compte (26/10/2026, brief de Cowork « une vue Leviers »).
--
-- Un levier = ce que la personne fait, en dehors de ses candidatures, pour renforcer son
-- dossier (glossaire : CONTEXT.md) : une compétition, un projet de recherche en labo, la
-- préparation d'un test en ligne, un projet perso, une certification ou un cours.
--
--   kind             competition | research | test_prep | project | course ;
--   status           todo (pas commencé) | doing (en cours) | done (fait) | dropped (abandonné) ;
--   next_day         le jour de la prochaine échéance (fuseau du compte), next_what ce qu'il y a
--                    à faire ce jour-là (« fin du round 2 ») ; l'un sans l'autre est permis ;
--   opportunity_id   l'offre du catalogue que le levier EST (un hackathon de l'espace Programmes,
--                    ajouté depuis sa fiche) — une offre que le compte voit (RLS) ;
--   interview_id     ou l'entretien qu'il prépare (page Entretiens, 142), DU MÊME compte (clé
--                    composée) ; un lien Kairo au plus : l'offre ou l'entretien ;
--   for_companies    « sert pour » : des entreprises (leur nom, comme partout dans Kairo) ;
--   for_applications « sert pour » : des candidatures DU MÊME compte (vérifié à l'ajout) ;
--   suggestion       la clé de la suggestion curée d'où il vient (app/src/lib/leviers/
--                    suggestions.ts), une fois par compte : rejouer « Ajouter » n'écrit rien.
--
-- La prochaine échéance n'est PAS recopiée dans `echeance` (160) : comme les dates limites du
-- catalogue et les rappels du Réseau, l'agenda la lit là où elle vit et la range par la même
-- fonction que les échéances (lib/agenda/agenda.ts, docs/adr/0001) — un levier pas commencé ou
-- en cours, daté, est dans Échéances et Aujourd'hui ; fait ou abandonné, il en sort.
--
-- Lu et écrit par la personne sous son jeton, rien d'autre (aucun worker, aucun modèle).
-- Verrou du paywall (140, 170) posé ici. Garde-fou d'abus : 200 leviers par compte.
--
-- Suppose : tenancy (030-036), paywall (140), entretiens (142). ADDITIVE : une table de plus,
-- deux fonctions. Rejouable. Sans elle, l'app tourne comme avant : la page Leviers dit qu'elle
-- n'est pas encore disponible, l'agenda ne lit aucun levier, la fiche ne propose rien.
-- Retour arrière : supabase/rollback/185_levier_down.sql.
-- =============================================================================

-- Les noms d'entreprises du « sert pour » : chacun de 1 à 200 caractères (un CHECK ne peut pas
-- parcourir un tableau sans fonction).
create or replace function public.levier_names_ok(names text[]) returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(bool_and(n is not null and char_length(btrim(n)) between 1 and 200), true)
  from unnest(names) as n
$$;

create table if not exists public.levier (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind             text not null
                   constraint levier_kind_check
                   check (kind in ('competition', 'research', 'test_prep', 'project', 'course')),
  title            text not null
                   constraint levier_title_check check (char_length(btrim(title)) between 1 and 200),
  status           text not null default 'todo'
                   constraint levier_status_check check (status in ('todo', 'doing', 'done', 'dropped')),
  next_day         date,
  next_what        text
                   constraint levier_next_what_check
                   check (next_what is null or char_length(btrim(next_what)) between 1 and 200),
  opportunity_id   uuid references public.opportunity(id) on delete set null,
  interview_id     uuid,
  link             text
                   constraint levier_link_check
                   check (link is null or (char_length(link) <= 2000 and link ~* '^https?://[^\s]+$')),
  note             text
                   constraint levier_note_check check (note is null or char_length(note) <= 2000),
  for_companies    text[] not null default '{}'
                   constraint levier_for_companies_check
                   check (cardinality(for_companies) <= 20 and public.levier_names_ok(for_companies)),
  for_applications uuid[] not null default '{}'
                   constraint levier_for_applications_check
                   check (cardinality(for_applications) <= 20 and array_position(for_applications, null) is null),
  suggestion       text
                   constraint levier_suggestion_check
                   check (suggestion is null or suggestion ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- L'entretien est du même compte : la clé composée le garantit (interview_id_user, 142) ;
  -- l'entretien supprimé, le levier reste, sans lien.
  constraint levier_interview_fk foreign key (interview_id, user_id)
    references public.interview (id, user_id) on delete set null (interview_id),
  constraint levier_one_link check (num_nonnulls(opportunity_id, interview_id) <= 1),
  constraint levier_suggestion_unique unique (user_id, suggestion)
);

create index if not exists levier_user_next on public.levier (user_id, next_day);
create index if not exists levier_opportunity on public.levier (opportunity_id) where opportunity_id is not null;
create index if not exists levier_interview on public.levier (interview_id) where interview_id is not null;

comment on table public.levier is
  'Leviers du compte : compétitions, recherche, préparation de tests, projets, cours — ce qui renforce son dossier (185).';

-- Les liens posés par la personne (sous son jeton) : l'offre est une offre qu'elle VOIT (la clé
-- étrangère seule ne voit pas la RLS : une offre réservée au propriétaire n'est pas liable par
-- un autre compte) ; les candidatures ajoutées au « sert pour » sont les siennes. Seuls les liens
-- AJOUTÉS sont vérifiés : une candidature supprimée depuis, une offre fermée depuis ne bloquent
-- pas l'écriture suivante. L'app écrit par upsert (`insert … on conflict (id) do update`) : les
-- déclencheurs BEFORE INSERT voient alors aussi une modification — « avant » est la ligne déjà là.
create or replace function public.levier_before_write() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  prev_opportunity  uuid;
  prev_applications uuid[] := '{}';
  existed           boolean := false;
begin
  if tg_op = 'UPDATE' then
    existed := true;
    prev_opportunity := old.opportunity_id;
    prev_applications := old.for_applications;
  else
    select true, l.opportunity_id, l.for_applications
      into existed, prev_opportunity, prev_applications
      from public.levier l where l.id = new.id;
    existed := coalesce(existed, false);
    prev_applications := coalesce(prev_applications, '{}');
  end if;
  if new.opportunity_id is not null
     and (not existed or new.opportunity_id is distinct from prev_opportunity)
     and not exists (select 1 from public.opportunity o where o.id = new.opportunity_id) then
    raise exception 'levier_before_write : offre introuvable' using errcode = '23503';
  end if;
  if exists (
    select 1
    from unnest(new.for_applications) as added(id)
    where not (added.id = any (prev_applications))
      and not exists (select 1 from public.application a where a.id = added.id and a.user_id = new.user_id)
  ) then
    raise exception 'levier_before_write : candidature d''un autre compte ou introuvable'
      using errcode = '23503';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists levier_before_write on public.levier;
create trigger levier_before_write before insert or update on public.levier
  for each row execute function public.levier_before_write();

-- 200 leviers par compte : au-delà, l'AJOUT est refusé (l'app le dit, rien n'est perdu). Un
-- upsert d'un levier déjà là est une modification : il ne compte pas.
create or replace function public.levier_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.levier where id = new.id) then
    return new;
  end if;
  if (select count(*) from public.levier where user_id = new.user_id) >= 200 then
    raise exception 'levier_cap: 200 leviers au plus par compte' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists levier_cap on public.levier;
create trigger levier_cap before insert on public.levier for each row execute function public.levier_cap();

alter table public.levier enable row level security;
drop policy if exists levier_own on public.levier;
create policy levier_own on public.levier for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Paywall (140, 170) : sans abonnement en cours, rien ne se lit ni ne s'écrit (drapeau faux : sans effet).
drop policy if exists paywall on public.levier;
create policy paywall on public.levier as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.levier from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.levier to authenticated;
revoke all on function public.levier_before_write() from public, anon, authenticated;
revoke all on function public.levier_cap() from public, anon, authenticated;

notify pgrst, 'reload schema';
