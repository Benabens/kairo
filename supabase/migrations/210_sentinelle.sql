-- =============================================================================
-- 210 — Sentinelle : comptes internes et passages du moniteur de parcours (02/11/2026,
--   docs/SENTINELLE.md). Demande de Ben : des parcours synthétiques qui tournent seuls en prod
--   (service cron Railway `kairo-sentinelle`, toutes les heures) et préviennent quand quelque
--   chose casse — cas réel du 29/10 : un ami n'a pas pu se connecter et personne ne l'a su.
--
--   kairo_internal_account  les comptes de Kairo qui ne sont PAS des personnes (les deux comptes de
--                           la sentinelle), désignés par leur identifiant, jamais par une adresse.
--                           Posés par Cowork (SQL), lus par les fonctions et les workers seulement.
--                           Un compte interne :
--                             · n'est compté dans aucune statistique de lancement (`launch_stats`) ;
--                             · n'a droit à AUCUNE dépense d'IA : sa ligne `llm_quota` est posée à
--                               0 $ par le déclencheur ci-dessous (tous les chemins payants du
--                               worker passent par ce plafond, docs/LLM-ROUTING.md) ; le worker ne
--                               l'enfile pas non plus pour la notation du jour (`routing.internal_users`) ;
--                             · ne reçoit jamais l'e-mail du jour (`alerts.asked`).
--   sentinel_secret         le jeton partagé avec la sentinelle (fermé, comme mail_inbound_secret).
--   sentinel_run            un passage de la sentinelle : début, fin, vert ou non, et pour chaque
--                           étape son statut, sa durée, sa phrase et ses temps mesurés. Ni capture,
--                           ni adresse de page, ni compte. Lu par le propriétaire seulement
--                           (Réglages › Santé). Gardé 90 jours.
--   sentinel_record(...)    (sentinelle, clé anon + jeton partagé) enregistre un passage. Jamais la
--                           clé service-role dans la sentinelle.
--   launch_stats(...)       réécrite à l'identique de la 191, comptes internes en moins.
--
-- Suppose : 016 (`llm_quota`), 030 (`kairo_is_owner`, `kairo_owner_id`), 140 (`kairo_has_access`,
-- verrou `paywall`), 191 (`launch_stats`, `signup_attribution`). ADDITIVE et rejouable. L'app et
-- les workers marchent sans elle (Santé dit « migration non appliquée », personne n'est interne).
-- Retour arrière : supabase/rollback/210_sentinelle_down.sql (remet la `launch_stats` de la 191).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Comptes internes.
-- -----------------------------------------------------------------------------
create table if not exists public.kairo_internal_account (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  label      text not null check (label ~ '^[a-z0-9._-]{1,40}$'),
  created_at timestamptz not null default now()
);

comment on table public.kairo_internal_account is
  'Comptes de Kairo qui ne sont pas des personnes (la sentinelle) : hors statistiques, aucune IA, aucun e-mail du jour. Par identifiant.';

alter table public.kairo_internal_account enable row level security;
revoke all on public.kairo_internal_account from public, anon, authenticated;
grant select on public.kairo_internal_account to service_role;

create or replace function public.kairo_is_internal(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (select 1 from public.kairo_internal_account i where i.user_id = p_user)
$$;
revoke all on function public.kairo_is_internal(uuid) from public, anon, authenticated;
grant execute on function public.kairo_is_internal(uuid) to service_role;

-- Aucune dépense d'IA pour un compte interne : son plafond mensuel passe à 0 $ dès qu'il est
-- marqué (une ligne existante est ramenée à 0, jamais relevée).
create or replace function public.kairo_internal_account_no_ai()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.llm_quota (user_id, monthly_usd) values (new.user_id, 0)
  on conflict (user_id) do update set monthly_usd = 0, updated_at = now();
  return new;
end;
$$;
revoke all on function public.kairo_internal_account_no_ai() from public, anon, authenticated;

drop trigger if exists kairo_internal_account_no_ai on public.kairo_internal_account;
create trigger kairo_internal_account_no_ai
  after insert on public.kairo_internal_account
  for each row execute function public.kairo_internal_account_no_ai();

-- -----------------------------------------------------------------------------
-- Passages de la sentinelle.
-- -----------------------------------------------------------------------------
create table if not exists public.sentinel_secret (
  value      text primary key check (length(value) >= 32),
  created_at timestamptz not null default now()
);
alter table public.sentinel_secret enable row level security;
revoke all on public.sentinel_secret from public, anon, authenticated, service_role;

create table if not exists public.sentinel_run (
  id          uuid primary key default gen_random_uuid(),
  started_at  timestamptz not null,
  finished_at timestamptz not null,
  ok          boolean not null,
  version     text check (version ~ '^[A-Za-z0-9._-]{1,40}$'),
  steps       jsonb not null check (jsonb_typeof(steps) = 'array'),
  created_at  timestamptz not null default now()
);
create index if not exists sentinel_run_started_idx on public.sentinel_run (started_at desc);

comment on table public.sentinel_run is
  'Un passage de la sentinelle (docs/SENTINELLE.md) : étapes, statuts, durées, phrases. Propriétaire seulement, 90 jours.';

alter table public.sentinel_run enable row level security;
revoke all on public.sentinel_run from public, anon, authenticated;
grant select on public.sentinel_run to authenticated;
do $$
begin
  drop policy if exists sentinel_run_owner_read on public.sentinel_run;
  create policy sentinel_run_owner_read on public.sentinel_run for select to authenticated
    using ((select public.kairo_is_owner()));
  drop policy if exists paywall on public.sentinel_run;
  create policy paywall on public.sentinel_run as restrictive for all to authenticated
    using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
end $$;

-- Enregistre un passage. Le contenu est REBÂTI champ par champ (identifiant d'étape, statut de
-- la liste fermée, nom de l'étape coupé à 80 signes, durée bornée, phrase coupée à 300 signes,
-- temps numériques) : rien d'autre que
-- ces champs n'entre, quoi que la sentinelle envoie. Rend l'identifiant du passage.
create or replace function public.sentinel_record(p_secret text, p_run jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_start  timestamptz;
  v_end    timestamptz;
  v_steps  jsonb;
  v_ver    text := nullif(p_run->>'version', '');
begin
  if p_secret is null or not exists (select 1 from public.sentinel_secret s where s.value = p_secret) then
    raise exception using errcode = '42501', message = 'Passage refusé.';
  end if;
  if p_run is null or jsonb_typeof(p_run) <> 'object' or jsonb_typeof(p_run->'steps') <> 'array' then
    raise exception using errcode = '22023', message = 'Passage illisible.';
  end if;
  v_start := (p_run->>'started_at')::timestamptz;
  v_end   := (p_run->>'finished_at')::timestamptz;
  if v_start is null or v_end is null or v_end < v_start
     or v_start < now() - interval '2 days' or v_end > now() + interval '10 minutes' then
    raise exception using errcode = '22023', message = 'Dates du passage invalides.';
  end if;
  if jsonb_array_length(p_run->'steps') > 40 then
    raise exception using errcode = '22023', message = 'Trop d''étapes.';
  end if;
  if v_ver is not null and v_ver !~ '^[A-Za-z0-9._-]{1,40}$' then
    v_ver := null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s->>'id',
           'status', s->>'status',
           'label', left(coalesce(s->>'label', ''), 80),
           'ms', case when s->>'ms' ~ '^[0-9]+(\.[0-9]+)?$' then least((s->>'ms')::numeric, 3600000)::int else 0 end,
           'detail', left(coalesce(s->>'detail', ''), 300),
           'metrics', coalesce((
             select jsonb_object_agg(m.key, least(m.value::numeric, 3600000)::int)
               from jsonb_each_text(case when jsonb_typeof(s->'metrics') = 'object' then s->'metrics' else '{}'::jsonb end) m
              where m.key ~ '^[a-z0-9_]{1,40}$' and m.value ~ '^[0-9]+(\.[0-9]+)?$'), '{}'::jsonb)
         ) order by o.n), '[]'::jsonb)
    into v_steps
    from jsonb_array_elements(p_run->'steps') with ordinality as o(s, n)
   where s->>'id' ~ '^[a-z0-9-]{1,40}$'
     and s->>'status' in ('ok', 'fail', 'warn', 'skip');

  insert into public.sentinel_run (started_at, finished_at, ok, version, steps)
  values (v_start, v_end, coalesce(p_run->>'ok' = 'true', false), v_ver, v_steps)
  returning id into v_id;

  delete from public.sentinel_run where started_at < now() - interval '90 days';
  return v_id;
end;
$$;
revoke all on function public.sentinel_record(text, jsonb) from public, authenticated;
grant execute on function public.sentinel_record(text, jsonb) to anon;

comment on function public.sentinel_record(text, jsonb) is
  'Sentinelle (clé anon + jeton partagé sentinel_secret) : enregistre un passage, rebâti champ par champ. Purge à 90 jours.';

-- -----------------------------------------------------------------------------
-- Compteur de lancement : la 191 à l'identique, les comptes internes en moins.
-- -----------------------------------------------------------------------------
create or replace function public.launch_stats(p_since date default date '2026-10-11')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_since timestamptz := (coalesce(p_since, date '2026-10-11')::timestamp at time zone 'Europe/Zurich');
  v_out jsonb;
begin
  if not public.kairo_is_owner() then
    raise exception using errcode = '42501', message = 'Réservé au propriétaire.';
  end if;

  with acc as (
    select u.id, u.created_at, u.last_sign_in_at,
           (u.created_at at time zone 'Europe/Zurich')::date as day
      from auth.users u
     where u.created_at >= v_since
       and u.id is distinct from public.kairo_owner_id()
       and not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
  ),
  enriched as (
    select a.id, a.day, a.created_at,
           coalesce(sa.source, 'direct') as source,
           coalesce(sa.campaign, '') as campaign,
           exists (select 1 from public.profile p where p.user_id = a.id and p.onboarded_at is not null) as onboarded,
           exists (select 1 from public.application x
                    where x.user_id = a.id and x.created_at < a.created_at + interval '24 hours') as activated,
           (a.created_at <= now() - interval '7 days') as eligible_j7,
           (   coalesce(a.last_sign_in_at >= a.created_at + interval '7 days', false)
            or exists (select 1 from public.application x
                        where x.user_id = a.id and greatest(x.created_at, x.updated_at) >= a.created_at + interval '7 days')
            or exists (select 1 from public.copilot_run r
                        where r.user_id = a.id and r.created_at >= a.created_at + interval '7 days')
           ) as active_j7
      from acc a
      left join public.signup_attribution sa on sa.user_id = a.id
  )
  select jsonb_build_object(
    'since', coalesce(p_since, date '2026-10-11'),
    'totals', (select jsonb_build_object(
        'signups',     count(*),
        'onboarded',   count(*) filter (where onboarded),
        'activated',   count(*) filter (where activated),
        'eligible_j7', count(*) filter (where eligible_j7),
        'active_j7',   count(*) filter (where eligible_j7 and active_j7)) from enriched),
    'by_day', coalesce((select jsonb_agg(d order by d->>'day') from (
        select jsonb_build_object('day', day, 'signups', count(*),
                                  'onboarded', count(*) filter (where onboarded),
                                  'activated', count(*) filter (where activated)) as d
          from enriched group by day) q), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(s order by (s->>'signups')::int desc, s->>'source') from (
        select jsonb_build_object('source', source, 'campaign', campaign, 'signups', count(*),
                                  'activated', count(*) filter (where activated),
                                  'eligible_j7', count(*) filter (where eligible_j7),
                                  'active_j7', count(*) filter (where eligible_j7 and active_j7)) as s
          from enriched group by source, campaign) q), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.launch_stats(date) from public, anon;
grant execute on function public.launch_stats(date) to authenticated;

comment on function public.launch_stats(date) is
  'Compteur de lancement : inscriptions par jour et par source, accueil fini, activés, actifs à J7. Des agrégats seulement. Propriétaire uniquement. Comptes internes (sentinelle) exclus (210).';
