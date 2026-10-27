-- =============================================================================
-- 191 — D'où viennent les inscrits (lancement public, 18/10/2026 ; écrite comme 131, renumérotée le
--   26/10 pour passer après le paywall 140 / 170 et la 190 : même ordre en local et en prod).
--
--   Une table, une ligne par compte : la source de la visite qui a mené à l'inscription
--   (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `ref`), « premier contact »,
--   écrite UNE fois et jamais réécrite. Rien d'autre : ni adresse, ni page, ni texte libre.
--   Pourquoi chez nous : Vercel Web Analytics ne montre pas les UTM sur notre offre.
--
--   `record_signup_attribution(...)` : appelée par l'app, sous la session du compte, juste
--   après la connexion qui a créé le compte (app/src/lib/attribution.ts). `security definer`
--   car la table n'a aucune politique d'écriture ; elle n'écrit que pour `auth.uid()`, que si
--   le compte a moins de 24 h (une reconnexion par un lien de campagne n'est pas une
--   inscription), et ne réécrit jamais. Valeurs refusées (ignorées) hors `[a-z0-9._-]{1,64}`.
--
--   `launch_stats(since)` : le compteur de lancement, propriétaire seulement
--   (`kairo_is_owner()`). Des AGRÉGATS : inscriptions par jour et par source, accueil fini,
--   activés, actifs à J7. Jamais un identifiant, une adresse ou une liste de comptes.
--   Le compte du propriétaire n'est jamais compté.
--
--   Définitions (affichées telles quelles dans Réglages) :
--     activé     : a suivi ou ignoré au moins une offre dans les 24 h après l'inscription ;
--     actif à J7 : une connexion ou une action (offre suivie, ignorée, candidature déplacée,
--                  copilote) 7 jours ou plus après l'inscription ; seuls les comptes qui ont
--                  7 jours sont comptés au dénominateur.
--   Jours : Europe/Zurich.
--
-- Suppose : 030 (`kairo_is_owner`, `kairo_owner_id`, `profile.onboarded_at`, `application.user_id`),
-- 080 (`copilot_run`), 140 (`kairo_has_access`, verrou `paywall`). ADDITIVE et rejouable. L'app marche sans elle (rien n'est enregistré,
-- la section dit « migration non appliquée »).
-- Retour arrière : supabase/rollback/191_signup_attribution_down.sql.
--
-- Paywall (140) : la table porte le verrou RESTRICTIF comme toute table d'un compte (sa ligne ne
-- se relit qu'avec un abonnement). `record_signup_attribution` n'appelle PAS `kairo_paywall_guard` :
-- elle s'exécute à la première connexion, avant tout abonnement possible — gardée, elle
-- n'enregistrerait aucune inscription. Elle n'ouvre aucune fonction ni aucun appel d'IA : une
-- ligne de provenance, une fois.
-- =============================================================================

create table if not exists public.signup_attribution (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  source      text check (source   ~ '^[a-z0-9._-]{1,64}$'),
  medium      text check (medium   ~ '^[a-z0-9._-]{1,64}$'),
  campaign    text check (campaign ~ '^[a-z0-9._-]{1,64}$'),
  content     text check (content  ~ '^[a-z0-9._-]{1,64}$'),
  ref         text check (ref      ~ '^[a-z0-9._-]{1,64}$'),
  created_at  timestamptz not null default now()
);

comment on table public.signup_attribution is
  'Source de la visite qui a mené à l''inscription (UTM, ref), premier contact, une ligne par compte. Jamais d''adresse ni de texte libre.';

alter table public.signup_attribution enable row level security;
revoke all on public.signup_attribution from public, anon, authenticated;
grant select on public.signup_attribution to authenticated;
do $$
begin
  drop policy if exists signup_attribution_own_read on public.signup_attribution;
  create policy signup_attribution_own_read on public.signup_attribution for select to authenticated
    using (user_id = (select auth.uid()));
  drop policy if exists paywall on public.signup_attribution;
  create policy paywall on public.signup_attribution as restrictive for all to authenticated
    using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
end $$;

-- -----------------------------------------------------------------------------
-- Écriture : par le compte lui-même, une fois, dans les 24 h de sa création.
-- Rend true si une ligne a été écrite.
-- -----------------------------------------------------------------------------
create or replace function public.record_signup_attribution(
  p_source text default null, p_medium text default null, p_campaign text default null,
  p_content text default null, p_ref text default null
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_ok  constant text := '^[a-z0-9._-]{1,64}$';
  s text := case when lower(p_source)   ~ v_ok then lower(p_source)   end;
  m text := case when lower(p_medium)   ~ v_ok then lower(p_medium)   end;
  c text := case when lower(p_campaign) ~ v_ok then lower(p_campaign) end;
  t text := case when lower(p_content)  ~ v_ok then lower(p_content)  end;
  r text := case when lower(p_ref)      ~ v_ok then lower(p_ref)      end;
begin
  if v_uid is null then return false; end if;
  if s is null and m is null and c is null and t is null and r is null then return false; end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.created_at >= now() - interval '24 hours') then
    return false;
  end if;
  insert into public.signup_attribution (user_id, source, medium, campaign, content, ref)
  values (v_uid, s, m, c, t, r)
  on conflict (user_id) do nothing;
  return found;
end;
$$;

revoke all on function public.record_signup_attribution(text, text, text, text, text) from public, anon;
grant execute on function public.record_signup_attribution(text, text, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Lecture : le compteur de lancement, propriétaire seulement. Un objet JSON.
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
  'Compteur de lancement : inscriptions par jour et par source, accueil fini, activés, actifs à J7. Des agrégats seulement. Propriétaire uniquement.';
