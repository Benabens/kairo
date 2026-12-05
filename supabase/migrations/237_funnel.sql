-- 237 — Entonnoir produit par semaine d'inscription (chantier analytics-hygiene, docs/ANALYTICS.md).
--
-- Inscription → profil rempli (onboarding) → abonnement souscrit → première offre notée → première
-- candidature → assistant connecté (MCP) → résiliation, compté UNIQUEMENT à partir de ce que la base
-- garde déjà : aucun outil tiers, aucun traceur, aucune donnée personnelle en sortie (des comptes par
-- semaine, jamais un identifiant, une adresse ni un contenu). Le propriétaire est exclu.
-- Le haut de l'entonnoir (visites de la landing, de /login) vit dans Vercel Web Analytics, les sessions
-- Checkout ouvertes puis abandonnées dans Stripe : docs/ANALYTICS.md dit où lire chaque marche.
--
-- « Offre notée » = le worker a noté au moins une offre pour le compte (automatique, sans action de la
-- personne : dit que la notation a démarré). « Offre retenue » = au moins une offre gardée dans le suivi
-- (une ligne `application`, quel que soit son statut) : le premier vrai geste sur une offre.
-- « Assistant connecté » = un consentement OAuth accordé à un client MCP (auth.oauth_consents, serveur
-- OAuth de Supabase), même révoqué depuis.
-- Lecture : propriétaire ou clé service (`select public.kairo_funnel();`, `scraper/funnel.py`).
-- Additive ; retour arrière : supabase/rollback/237_funnel_down.sql.

create or replace function public.kairo_funnel(p_since date default (current_date - 84))
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not (public.kairo_is_owner() or auth.role() = 'service_role') then
    raise exception 'réservé au propriétaire' using errcode = '42501';
  end if;

  with acc as (
    select u.id,
           date_trunc('week', u.created_at at time zone 'Europe/Zurich')::date as week
      from auth.users u
     where (u.created_at at time zone 'Europe/Zurich')::date >= p_since
       and u.id is distinct from public.kairo_owner_id()
  ),
  marks as (
    select a.week,
           exists (select 1 from public.profile p where p.user_id = a.id and p.onboarded_at is not null) as onboarded,
           exists (select 1 from public.subscription s
                    where s.user_id = a.id and s.stripe_subscription_id is not null) as subscribed,
           exists (select 1 from public.subscription s
                    where s.user_id = a.id and s.status in ('active', 'trialing', 'past_due')
                      and not coalesce(s.cancel_at_period_end, false)) as paying_now,
           exists (select 1 from public.opportunity_user o where o.user_id = a.id and o.score is not null) as scored,
           exists (select 1 from public.application x where x.user_id = a.id) as kept,
           exists (select 1 from public.application x
                    where x.user_id = a.id and (x.applied_at is not null or x.submitted_at is not null)) as applied,
           exists (select 1 from auth.oauth_consents c where c.user_id = a.id) as mcp,
           exists (select 1 from public.subscription s
                    where s.user_id = a.id and s.stripe_subscription_id is not null
                      and (s.status = 'canceled' or coalesce(s.cancel_at_period_end, false))) as cancelled
      from acc a
  )
  select jsonb_build_object(
           'depuis', p_since,
           'semaines', coalesce(jsonb_agg(w order by w ->> 'semaine'), '[]'::jsonb))
    into result
    from (
      select jsonb_build_object(
               'semaine', week,
               'inscrits', count(*),
               'profil_rempli', count(*) filter (where onboarded),
               'abonnes', count(*) filter (where subscribed),
               'payants_aujourd_hui', count(*) filter (where paying_now),
               'offre_notee', count(*) filter (where scored),
               'offre_retenue', count(*) filter (where kept),
               'candidature', count(*) filter (where applied),
               'assistant_connecte', count(*) filter (where mcp),
               'resilies', count(*) filter (where cancelled)) as w
        from marks
       group by week
    ) weeks;
  return result;
end;
$$;

revoke all on function public.kairo_funnel(date) from public, anon;
grant execute on function public.kairo_funnel(date) to authenticated, service_role;

comment on function public.kairo_funnel(date) is
  'Entonnoir par semaine d''inscription, comptes seulement, propriétaire exclu (237, docs/ANALYTICS.md). Propriétaire ou service.';
