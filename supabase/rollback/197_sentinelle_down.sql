-- Retour arrière de la 197 (sentinelle) : la `launch_stats` de la 191 revient telle quelle, puis
-- tout ce que la 197 a créé disparaît. Les lignes `llm_quota` à 0 $ posées pour les comptes
-- internes RESTENT (un plafond à 0 ne coûte rien ; les retirer est un acte explicite).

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

drop function if exists public.sentinel_record(text, jsonb);
drop table if exists public.sentinel_run;
drop table if exists public.sentinel_secret;
drop trigger if exists kairo_internal_account_no_ai on public.kairo_internal_account;
drop function if exists public.kairo_internal_account_no_ai();
drop function if exists public.kairo_is_internal(uuid);
drop table if exists public.kairo_internal_account;
