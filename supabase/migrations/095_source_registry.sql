-- =============================================================================
-- 095 — Registre des sources (entreprise → plateforme) et entreprises suivies
--
-- Chantier « couverture des sources » (docs/SOURCES.md). Kairo ratait des offres parce que
-- la liste des pages carrières collectées vivait en dur dans scraper/config.yaml : 37
-- boards, quatre plateformes. Trois tables :
--
--   source_registry  un board = une entreprise chez une plateforme (Eightfold, Workday,
--                    Oracle, Greenhouse…) + ce qu'il faut pour l'interroger. Deux origines :
--                    `audit` (scraper/registry.yaml, synchronisé par registry_jobs.py sync) et
--                    `user` (demandé par un compte, validé avant d'entrer). Le collecteur
--                    parcourt les lignes `active`. Partagé par tous les comptes.
--   company_follow   « je suis cette entreprise » : (compte, board). Par compte.
--   source_request   « voici l'adresse d'une page carrière » : la file que traite
--                    scraper/registry_jobs.py (détection de la plateforme, validation —
--                    la source répond et rend des offres —, entrée au registre, suivi).
--                    Vercel ne lit jamais l'adresse donnée par un compte : il l'enfile.
--                    Seules les sources servies par le fournisseur lui-même entrent sans
--                    relecture ; une plateforme sur un domaine maison attend (`review`).
--
-- ADDITIVE : aucune table existante n'est touchée, aucun code en service n'en dépend
-- (le collecteur lit le fichier du registre si la table manque). Rejouable.
-- Retour arrière : supabase/rollback/095_source_registry_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Le registre : faits publics (une entreprise, sa plateforme), partagés
-- -----------------------------------------------------------------------------
create table if not exists public.source_registry (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null check (provider ~ '^[a-z][a-z0-9_]{1,30}$'),
  -- Clé du board chez le fournisseur ; entre dans `opportunity.source` (ats:<provider>:<slug>).
  slug         text not null check (char_length(slug) between 1 and 200),
  company      text not null check (char_length(company) between 1 and 200),
  params       jsonb not null default '{}'::jsonb,
  -- Board réservé aux étudiants : collecté sans filtre de titres.
  all_titles   boolean not null default false,
  careers_url  text check (careers_url is null or char_length(careers_url) <= 2000),
  status       text not null default 'active' check (status in ('active', 'paused', 'broken')),
  origin       text not null default 'audit' check (origin in ('audit', 'user')),
  validated_at timestamptz,
  -- Santé, tenue par l'ingestion d'après le journal du scan (scrape_run.source_metrics.boards).
  last_run_at  timestamptz,
  last_ok_at   timestamptz,
  last_count   integer,
  last_error   text,
  fail_count   integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (provider, slug)
);

comment on table public.source_registry is
  'Registre entreprise → plateforme de recrutement, parcouru par le collecteur (docs/SOURCES.md).';

alter table public.source_registry enable row level security;

-- Tout compte connecté lit le registre ; aucun n'y écrit (service_role seulement : la
-- synchronisation du fichier, le traitement des demandes, la santé).
drop policy if exists source_registry_read on public.source_registry;
create policy source_registry_read on public.source_registry
  for select to authenticated using (true);

revoke all on public.source_registry from anon, authenticated;
-- Colonne par colonne : ni `params` (détail technique), ni l'erreur brute d'un scan, ni
-- `careers_url` (pour une source demandée par un compte, c'est l'adresse qu'il a collée).
grant select (id, provider, slug, company, status, origin, last_ok_at, last_count, created_at)
  on public.source_registry to authenticated;
grant all on public.source_registry to service_role;

-- -----------------------------------------------------------------------------
-- Entreprises suivies : par compte
-- -----------------------------------------------------------------------------
create table if not exists public.company_follow (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  registry_id uuid not null references public.source_registry(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, registry_id)
);

create index if not exists company_follow_registry_idx on public.company_follow (registry_id);

alter table public.company_follow enable row level security;

drop policy if exists company_follow_read on public.company_follow;
create policy company_follow_read on public.company_follow
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists company_follow_insert on public.company_follow;
create policy company_follow_insert on public.company_follow
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists company_follow_delete on public.company_follow;
create policy company_follow_delete on public.company_follow
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.company_follow from anon, authenticated;
-- À l'insertion, le compte ne nomme que le board : `user_id` et la date viennent de la base.
grant select, delete on public.company_follow to authenticated;
grant insert (registry_id) on public.company_follow to authenticated;
grant all on public.company_follow to service_role;

-- -----------------------------------------------------------------------------
-- Demandes d'ajout : l'adresse d'une page carrière, en attente de vérification
-- -----------------------------------------------------------------------------
create table if not exists public.source_request (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- https seulement : le worker ne lit jamais une adresse en clair ni un schéma exotique.
  url          text not null check (url ~ '^https://[^[:space:]]+$' and char_length(url) <= 2000),
  -- Le nom que le compte donne à l'entreprise : un repli seulement. Celui que dit la
  -- plateforme ou le site passe devant (une source vaut pour tous les comptes).
  company      text check (company is null or char_length(company) between 1 and 120),
  -- `review` : plateforme reconnue, mais sur un domaine qui n'est pas celui du fournisseur ;
  -- elle attend une vérification à la main (le board ajouté à registry.yaml la fait aboutir).
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'rejected', 'review')),
  -- Pourquoi la demande est refusée ou attend, en une phrase lisible.
  reason       text check (reason is null or char_length(reason) <= 500),
  registry_id  uuid references public.source_registry(id) on delete set null,
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists source_request_pending_idx
  on public.source_request (created_at) where status = 'pending';
create index if not exists source_request_user_idx on public.source_request (user_id, created_at desc);

alter table public.source_request enable row level security;

-- Un compte lit ses demandes et en dépose une NEUVE (en attente, sans verdict) ; il ne
-- modifie rien ensuite : le verdict est écrit par le worker.
drop policy if exists source_request_read on public.source_request;
create policy source_request_read on public.source_request
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists source_request_insert on public.source_request;
create policy source_request_insert on public.source_request
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending' and reason is null and registry_id is null and processed_at is null
  );

revoke all on public.source_request from anon, authenticated;
-- À l'insertion, le compte ne donne que l'adresse et le nom : ni le compte, ni le verdict, ni
-- la date (la file est traitée par ancienneté : une date choisie passerait devant les autres).
grant select on public.source_request to authenticated;
grant insert (url, company) on public.source_request to authenticated;
grant all on public.source_request to service_role;

-- Dix demandes ouvertes (en attente ou en vérification à la main) au plus par compte :
-- chaque demande coûte au worker des requêtes vers un site tiers, à chaque passe pour celles
-- en vérification. (La route de l'app borne aussi le rythme : rateLimit.)
create or replace function public.kairo_source_request_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 95));
  if (select count(*) from public.source_request r
      where r.user_id = new.user_id and r.status in ('pending', 'review')) >= 10 then
    raise exception using errcode = 'P0001',
      message = 'Tu as déjà dix pages carrières en cours de vérification. Réessaie quand elles sont traitées.';
  end if;
  return new;
end $$;

revoke all on function public.kairo_source_request_cap() from public, anon, authenticated;

drop trigger if exists source_request_cap on public.source_request;
create trigger source_request_cap
  before insert on public.source_request
  for each row execute function public.kairo_source_request_cap();

-- Cadence des demandes (migration 071, si elle est là) : dix par heure et par compte.
do $$
begin
  if to_regclass('public.rate_limit_rule') is not null then
    insert into public.rate_limit_rule (scope, max_hits, window_seconds, note)
    values ('source_request', 10, 3600, 'Demandes de suivi d''une page carrière (095)')
    on conflict (scope) do nothing;
  end if;
end $$;

notify pgrst, 'reload schema';
