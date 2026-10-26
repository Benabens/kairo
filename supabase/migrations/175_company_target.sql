-- =============================================================================
-- 175 — Entreprises cibles : la liste ordonnée de chaque compte (brief de Ben du 21/10/2026).
--
-- « Goldman Sachs etc., c'est mes meilleurs : il faut que ça soit tout en haut. » Chaque
-- compte dit LUI-MÊME les entreprises qu'il vise, en deux niveaux : 1 « rêve », 2 « cible ».
-- Kairo propose des familles d'entreprises (banques d'investissement, trading quantitatif,
-- fonds, big tech, laboratoires d'IA) que la personne coche : rien n'est posé d'office.
--
--   company_target              une ligne par (compte, entreprise), avec son niveau et sa
--                               place dans la liste ;
--   company_target_set          remplace la liste du compte, dans l'ordre donné (une seule
--                               écriture, refusée en entier si un élément est mal formé) ;
--   company_target_list         la liste du compte, chaque entreprise avec les NOMS qui la
--                               désignent : le sien, et les alias de l'organisation du Réseau
--                               que ce nom désigne (alias explicites, migration 024) ;
--   kairo_company_targets       la même, pour le compte pour lequel le worker agit
--                               (service_role seul : classement, `scraper/scoring/ranking.py`) ;
--   kairo_target_names          les noms de chaque entreprise de toutes les listes, sans dire
--                               à qui elles sont
--                               (service_role seul : passe des offres mortes, qui ne présume
--                               jamais retirée par son âge une reprise d'une entreprise cible
--                               sans page carrière lisible).
--
-- Une entreprise se reconnaît par son nom normalisé (`reseau.organization_match_key`) et par
-- les alias EXPLICITES — ceux du Réseau du compte, et ceux du catalogue des firmes
-- (`scraper/top_firms.yaml`, lu par l'app et le scraper) — jamais par ressemblance.
--
-- Effet : le CLASSEMENT seulement (`rank_version`, docs/RANKING.md § 14). Aucune note d'IA
-- n'est refaite : la liste n'entre dans aucun prompt ni dans `score_version`. Chaque
-- enregistrement enfile un job `rerank` (app). Suppose : tenancy (030-036), Réseau (024).
-- Paywall : politique restrictive `paywall` (140) ; les RPC sont `security invoker`, elles la
-- subissent. ADDITIVE : rien d'existant n'est touché. Rejouable. Sans elle, l'app tourne : la section
-- « Entreprises cibles » dit qu'elle n'est pas encore disponible, le classement ignore les
-- cibles (`app/src/lib/targets-db.ts`, `scraper/scoring/ranking.py`).
-- Retour arrière : supabase/rollback/175_company_target_down.sql.
-- =============================================================================

create table if not exists public.company_target (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company    text not null
             constraint company_target_company_check
             check (btrim(company) <> '' and char_length(company) <= 120),
  match_key  text not null,
  -- 1 : rêve ; 2 : cible.
  tier       smallint not null constraint company_target_tier_check check (tier in (1, 2)),
  -- Place dans la liste du compte (0 = en tête), tous niveaux confondus.
  position   smallint not null default 0
             constraint company_target_position_check check (position between 0 and 59),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_target_one_per_company unique (user_id, match_key)
);

comment on table public.company_target is
  'Entreprises que le compte vise (1 rêve, 2 cible), dans son ordre : remontent ses offres au classement (rank_version), jamais une note d''IA.';

create index if not exists company_target_user_idx on public.company_target (user_id, position);

-- Au plus 60 entreprises par compte (au-delà, ce n'est plus une liste de cibles).
create or replace function public.company_target_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, public, reseau, extensions
as $$
begin
  new.company := btrim(regexp_replace(new.company, '\s+', ' ', 'g'));
  if new.company = '' then
    raise exception 'company_target_company_check : nom d''entreprise vide' using errcode = '23514';
  end if;
  new.match_key := reseau.organization_match_key(new.company);
  if new.match_key = '' then
    raise exception 'company_target_company_check : nom d''entreprise vide' using errcode = '23514';
  end if;
  -- `insert … on conflict do update` passe aussi par ici : la ligne qu'il met à jour ne
  -- compte pas.
  if tg_op = 'INSERT' and (select count(*) from public.company_target t
                           where t.user_id = new.user_id
                             and t.match_key <> new.match_key) >= 60 then
    raise exception 'company_target_limit : 60 entreprises au plus' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists company_target_normalize on public.company_target;
create trigger company_target_normalize before insert or update on public.company_target
  for each row execute function public.company_target_normalize();

alter table public.company_target enable row level security;
drop policy if exists company_target_own on public.company_target;
create policy company_target_own on public.company_target for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Paywall (140, 170) : la politique RESTRICTIVE de toute table d'un compte. Sans effet tant que
-- `kairo_config.paywall` est faux ; sautée si la 140 n'est pas là (rejouer la 175 après elle).
do $$
begin
  if to_regprocedure('public.kairo_has_access()') is not null then
    drop policy if exists paywall on public.company_target;
    create policy paywall on public.company_target as restrictive for all to authenticated
      using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
  end if;
end
$$;

revoke all on public.company_target from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.company_target to authenticated;
grant select on public.company_target to service_role;

-- -----------------------------------------------------------------------------
-- Les noms d'une entreprise du compte : le sien, puis les alias de l'organisation du Réseau
-- que ce nom désigne (alias explicites seulement), un par clé. Un compte connecté ne lit que
-- SON Réseau, quel que soit `p_owner` (qui ne sert qu'au worker, sans jeton de compte).
-- -----------------------------------------------------------------------------
create or replace function public.company_target_names(p_owner uuid, p_company text, p_key text)
returns text[]
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select array[p_company] || coalesce(array(
    select alias from (
      select distinct on (other.match_key) other.alias, other.match_key
      from reseau.organization_alias named
      join reseau.organization_alias other
        on other.organization_id = named.organization_id
       and other.owner_id = named.owner_id
      where named.owner_id = coalesce((select auth.uid()), p_owner)
        and named.match_key = p_key
        and other.match_key <> p_key
      order by other.match_key, other.alias
    ) a
    order by alias
  ), '{}')
$$;

revoke all on function public.company_target_names(uuid, text, text) from public, anon;
grant execute on function public.company_target_names(uuid, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Remplacer la liste du compte : `p_items` = [{"company": "…", "tier": 1|2}, …], dans l'ordre.
-- -----------------------------------------------------------------------------
create or replace function public.company_target_set(p_items jsonb)
returns setof public.company_target
language plpgsql volatile security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
begin
  if v_uid is null then
    raise exception 'company_target_set : compte requis' using errcode = '42501';
  end if;
  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'company_target_set : liste attendue' using errcode = '22023';
  end if;
  if jsonb_array_length(v_items) > 60 then
    raise exception 'company_target_limit : 60 entreprises au plus' using errcode = '23514';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_items) i
    group by reseau.organization_match_key(i ->> 'company')
    having count(*) > 1
  ) then
    raise exception 'company_target_duplicate : la même entreprise deux fois' using errcode = '23505';
  end if;

  delete from public.company_target t
   where t.user_id = v_uid
     and t.match_key not in (
       select reseau.organization_match_key(i ->> 'company') from jsonb_array_elements(v_items) i
     );

  insert into public.company_target (company, tier, position)
  select i.value ->> 'company', (i.value ->> 'tier')::smallint, (i.ordinality - 1)::smallint
  from jsonb_array_elements(v_items) with ordinality i
  on conflict (user_id, match_key) do update
     set company = excluded.company, tier = excluded.tier, position = excluded.position;

  return query
    select * from public.company_target t where t.user_id = v_uid order by t.position;
end $$;

revoke all on function public.company_target_set(jsonb) from public, anon;
grant execute on function public.company_target_set(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- La liste du compte, avec les noms qui désignent chaque entreprise.
-- -----------------------------------------------------------------------------
create or replace function public.company_target_list()
returns table (id uuid, company text, tier smallint, "position" smallint, names text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select t.id, t.company, t.tier, t.position,
         public.company_target_names(t.user_id, t.company, t.match_key)
  from public.company_target t
  where t.user_id = (select auth.uid())
  order by t.position, t.match_key
$$;

revoke all on function public.company_target_list() from public, anon;
grant execute on function public.company_target_list() to authenticated;

-- -----------------------------------------------------------------------------
-- Worker (service_role) : la liste du compte pour lequel il agit.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_company_targets(p_user uuid)
returns table (company text, tier smallint, "position" smallint, names text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select t.company, t.tier, t.position,
         public.company_target_names(t.user_id, t.company, t.match_key)
  from public.company_target t
  where t.user_id = p_user
  order by t.position, t.match_key
$$;

-- Les noms de chaque entreprise de toutes les listes (dédoublonnés, sans le compte) : une
-- reprise d'agrégateur d'une entreprise cible, quel que soit le compte, n'est jamais présumée
-- retirée par son âge quand Kairo ne lit aucune page carrière de cette entreprise.
create or replace function public.kairo_target_names()
returns table (names text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select distinct public.company_target_names(t.user_id, t.company, t.match_key)
  from public.company_target t
$$;

revoke all on function public.kairo_company_targets(uuid) from public, anon, authenticated;
revoke all on function public.kairo_target_names() from public, anon, authenticated;
grant execute on function public.kairo_company_targets(uuid) to service_role;
grant execute on function public.kairo_target_names() to service_role;

notify pgrst, 'reload schema';
