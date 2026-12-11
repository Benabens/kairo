-- 247_admin_money_ai.sql — admin v2, lot 3 : les onglets « Argent » et « IA » (11/12/2026).
-- STRICTEMENT ADDITIVE : deux fonctions en lecture, rien d'autre. Aucune table, aucune colonne, aucune
-- donnée modifiée. Retour arrière : supabase/rollback/247_admin_money_ai_down.sql.
-- Plan : docs/plans/admin-lot-3.md § Données. `admin_overview()` (245) donne les nombres ; il manque les
-- NOMS derrière (qui renouvelle, qui a un paiement refusé, qui est offert), les mouvements sur 30 jours
-- glissants (la 245 : le mois civil, 50 lignes), la source des abonnés payants, le coût du mois par usage,
-- les comptes au plafond par compte et les échecs du MOIS par catégorie (la 245 : 14 jours).
--
--  1. `admin_money_detail()` : mouvements du revenu mensuel sur 30 jours (500 lignes au plus, l'adresse du
--     compte quand il existe encore), renouvellements annuels sous 30 jours, paiements refusés, offerts et
--     la fin de leur gratuité, abonnés payants avec leur source d'acquisition (`signup_attribution`).
--     Mêmes règles que la 245 : `kairo_private.admin_money()` (part mensuelle, offert, refusé) et
--     `admin_counted()` (propriétaire et comptes internes exclus).
--  2. `admin_ai_detail()` : coût et appels du mois par usage (`llm_usage.kind`), comptes à 80 % ou plus de
--     LEUR plafond (llm_quota s'il existe, sinon le plafond du plan Pro : 4 $ ou la valeur posée sur
--     l'abonnement Stripe — même ordre que scraper/scoring/routing.py › check_quota), échecs du mois par
--     catégorie (`llm_job.error_kind`).
--
-- Garde : `kairo_private.admin_guard()` en tête de chaque fonction (propriétaire seul, jamais un jeton
-- MCP) ; `security definer` car les tables lues sont fermées à la Data API.

-- ------------------------------------------------------------------------------------------------
-- 1. Argent
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_money_detail()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  return (
    with m as (select * from kairo_private.admin_money(now()))
    select jsonb_build_object(
      'movements_30d', coalesce((
        select jsonb_agg(jsonb_build_object('account_id', e.account_id, 'email', u.email, 'at', e.at,
                                            'movement', e.movement, 'mrr_before', e.mrr_before,
                                            'mrr_after', e.mrr_after) order by e.at desc, e.id desc)
          from (select * from public.subscription_mrr_event x
                 where x.at >= now() - interval '30 days' and kairo_private.admin_counted(x.account_id)
                 order by x.at desc, x.id desc
                 limit 500) e
          left join auth.users u on u.id = e.account_id), '[]'::jsonb),
      -- Même fenêtre que `admin_overview() -> money.renewals_30d`.
      'renewals', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email,
                                            'current_period_end', m.current_period_end,
                                            'amount_cents', s.amount_cents) order by m.current_period_end)
          from m
          join public.subscription s on s.user_id = m.user_id
          join auth.users u on u.id = m.user_id
         where m."interval" = 'year' and m.status = 'active' and not m.cancel_at_period_end
           and m.current_period_end >= now() and m.current_period_end < now() + interval '30 days'), '[]'::jsonb),
      'payment_failed', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'status', m.status,
                                            'share_cents', m.share_cents) order by u.email)
          from m join auth.users u on u.id = m.user_id
         where m.payment_failed), '[]'::jsonb),
      'gifts', coalesce((
        select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'status', m.status,
                                            'gift', m.gift, 'gift_ends_at', m.gift_ends_at)
                         order by m.gift_ends_at nulls last)
          from m join auth.users u on u.id = m.user_id
         where m.gifted), '[]'::jsonb),
      -- Une ligne par abonné payant : l'app groupe par source lisible (`payingSources`).
      'paying_sources', coalesce((
        select jsonb_agg(jsonb_build_object('source', a.source, 'medium', a.medium, 'ref', a.ref,
                                            'share_cents', m.share_cents))
          from m left join public.signup_attribution a on a.user_id = m.user_id
         where m.share_cents > 0), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.admin_money_detail() from public, anon;
grant execute on function public.admin_money_detail() to authenticated;
comment on function public.admin_money_detail() is
  'Administration › Argent (247) : mouvements du revenu mensuel sur 30 jours, renouvellements annuels, paiements refusés, offerts, sources des payants. Propriétaire seul (admin_guard).';

-- ------------------------------------------------------------------------------------------------
-- 2. IA
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_ai_detail()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
begin
  perform kairo_private.admin_guard();
  return jsonb_build_object(
    -- Un appel = une requête au fournisseur (`calls`, 018) ; une ligne d'avant la 018 compte pour un.
    'by_kind', coalesce((
      select jsonb_agg(jsonb_build_object('kind', k.kind, 'calls', k.calls, 'cost_usd', k.cost) order by k.cost desc)
        from (select l.kind, sum(greatest(l.calls, 1))::bigint as calls, sum(l.cost_usd) as cost
                from public.llm_usage l
               where l.created_at >= month_start
               group by l.kind) k), '[]'::jsonb),
    'at_cap', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'email', u.email, 'cost_usd', c.cost,
                                          'cap_usd', c.cap) order by c.cost / c.cap desc)
        from (
          -- Comme `routing.check_quota` : sans abonnement en cours (`running()`, 3 jours de grâce
          -- après la fin de période), aucun plafond ; sinon llm_quota, puis la valeur de l'abonnement.
          select sp.user_id, sp.cost,
                 case when s.plan = 'pro' and s.status in ('active', 'trialing', 'past_due')
                           and (s.current_period_end is null or s.current_period_end > now() - interval '3 days')
                      then coalesce(q.monthly_usd,
                                    case when (s.limits ->> 'api_spend_cap_usd_per_month') ~ '^[0-9]+(\.[0-9]+)?$'
                                         then (s.limits ->> 'api_spend_cap_usd_per_month')::numeric
                                         -- = SPEND_CAP_USD_PER_MONTH[PRO] de scraper/scoring/plans.py.
                                         else 4.0 end)
                 end as cap
            from (select l.user_id, sum(l.cost_usd) as cost from public.llm_usage l
                   where l.created_at >= month_start group by l.user_id) sp
            left join public.llm_quota q on q.user_id = sp.user_id
            left join public.subscription s on s.user_id = sp.user_id
           where kairo_private.admin_counted(sp.user_id)
        ) c
        join auth.users u on u.id = c.user_id
       where c.cap > 0 and c.cost >= c.cap * 0.8), '[]'::jsonb),
    'failed_by_kind', coalesce((
      select jsonb_object_agg(f.kind, f.n)
        from (select coalesce(j.error_kind, 'unknown') as kind, count(*) as n from public.llm_job j
               where j.status = 'failed' and coalesce(j.finished_at, j.created_at) >= month_start
               group by 1) f), '{}'::jsonb)
  );
end;
$$;
revoke all on function public.admin_ai_detail() from public, anon;
grant execute on function public.admin_ai_detail() to authenticated;
comment on function public.admin_ai_detail() is
  'Administration › IA (247) : coût du mois par usage, comptes à 80 % de leur plafond ou plus, échecs du mois par catégorie. Propriétaire seul (admin_guard).';

notify pgrst, 'reload schema';
