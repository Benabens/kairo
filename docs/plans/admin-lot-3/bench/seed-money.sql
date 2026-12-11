-- Banc admin lot 3 (base LOCALE kairo_rest, jamais la prod) : de quoi remplir les onglets Argent et IA.
-- Neuf comptes inventés, un compte interne, 90 jours d'instantanés avec un trou de 4 jours puis un jour isolé, des
-- mouvements du revenu sur 30 jours, un mois d'usage d'IA et d'échecs. Après seed.sql (scripts/opening).
\set ON_ERROR_STOP 1
begin;
update public.kairo_config set signup_open = true where true;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000a001', 'lea.martin@example.org'),
  ('00000000-0000-4000-8000-00000000a002', 'hugo.bernard@example.org'),
  ('00000000-0000-4000-8000-00000000a003', 'ines.petit@example.org'),
  ('00000000-0000-4000-8000-00000000a004', 'noah.durand@example.org'),
  ('00000000-0000-4000-8000-00000000a005', 'chloe.leroy@example.org'),
  ('00000000-0000-4000-8000-00000000a006', 'lucas.moreau@example.org'),
  ('00000000-0000-4000-8000-00000000a007', 'emma.simon@example.org'),
  ('00000000-0000-4000-8000-00000000a008', 'adam.laurent@example.org'),
  ('00000000-0000-4000-8000-00000000a009', 'jade.michel@example.org'),
  ('00000000-0000-4000-8000-00000000a0ff', 'sentinelle@example.org')
on conflict (id) do nothing;
insert into public.kairo_internal_account (user_id, label) values ('00000000-0000-4000-8000-00000000a0ff', 'sentinelle')
on conflict do nothing;

insert into public.subscription (user_id, plan, status, amount_cents, "interval", gift, started_at, ended_at,
                                 current_period_end, cancel_at_period_end) values
  ('00000000-0000-4000-8000-00000000a001', 'pro', 'active',   900,  'month', false, now() - interval '80 days',  null, now() + interval '18 days', false),
  ('00000000-0000-4000-8000-00000000a002', 'pro', 'active',   7900, 'year',  false, now() - interval '353 days', null, now() + interval '12 days', false),
  ('00000000-0000-4000-8000-00000000a003', 'pro', 'active',   900,  'month', false, now() - interval '20 days',  null, now() + interval '10 days', false),
  ('00000000-0000-4000-8000-00000000a004', 'pro', 'past_due', 900,  'month', false, now() - interval '70 days',  null, now() + interval '2 days',  false),
  ('00000000-0000-4000-8000-00000000a005', 'pro', 'trialing', 900,  'month', true,  now() - interval '9 days',   null, now() + interval '5 days',  false),
  ('00000000-0000-4000-8000-00000000a006', 'pro', 'active',   900,  'month', false, now() - interval '8 days',   null, now() + interval '22 days', false),
  ('00000000-0000-4000-8000-00000000a007', 'pro', 'canceled', 900,  'month', false, now() - interval '60 days',  now() - interval '10 days', now() - interval '10 days', false),
  ('00000000-0000-4000-8000-00000000a008', 'pro', 'trialing', 900,  'month', true,  now() - interval '3 days',   null, now() + interval '27 days', false),
  ('00000000-0000-4000-8000-00000000a009', 'pro', 'active',   7900, 'year',  false, now() - interval '50 days',  null, now() + interval '320 days', true)
on conflict (user_id) do update set plan = excluded.plan, status = excluded.status, amount_cents = excluded.amount_cents,
  "interval" = excluded."interval", gift = excluded.gift, started_at = excluded.started_at, ended_at = excluded.ended_at,
  current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end;

insert into public.signup_attribution (user_id, source, medium, ref) values
  ('00000000-0000-4000-8000-00000000a001', 'linkedin', 'social', null),
  ('00000000-0000-4000-8000-00000000a002', null, null, 'lea'),
  ('00000000-0000-4000-8000-00000000a003', 'google', 'cpc', null),
  ('00000000-0000-4000-8000-00000000a006', 'linkedin', 'social', null)
on conflict (user_id) do nothing;

-- Mouvements : 30 derniers jours (dont un compte supprimé depuis) et un plus ancien, hors fenêtre.
insert into public.subscription_mrr_event (account_id, at, mrr_before, mrr_after, movement, source) values
  ('00000000-0000-4000-8000-00000000a003', now() - interval '20 days', 0, 900, 'new', 'webhook'),
  ('00000000-0000-4000-8000-00000000a006', now() - interval '8 days', 0, 900, 'reactivation', 'webhook'),
  ('00000000-0000-4000-8000-00000000a007', now() - interval '10 days', 900, 0, 'churn', 'webhook'),
  ('00000000-0000-4000-8000-00000000dead', now() - interval '3 days', 900, 0, 'churn', 'snapshot'),
  ('00000000-0000-4000-8000-00000000a009', now() - interval '5 days', 900, 658, 'contraction', 'webhook'),
  ('00000000-0000-4000-8000-00000000a001', now() - interval '15 days', 450, 900, 'expansion', 'snapshot'),
  ('00000000-0000-4000-8000-00000000a002', now() - interval '45 days', 0, 658, 'new', 'backfill');

-- 90 jours d'instantanés, en marches ; les jours J-43 à J-40 manquent (le résumé n'a pas tourné).
insert into public.admin_daily (day, accounts, paying, gifted, mrr_cents)
select d::date, 20 + (89 - g) / 6,
       case when g > 70 then 2 when g > 45 then 3 when g > 30 then 4 when g > 15 then 5 else 6 end,
       1,
       case when g > 70 then 1800 when g > 45 then 2700 when g > 30 then 3558 when g > 15 then 4016
            when g > 5 then 4458 else 4916 end
  from generate_series(1, 89) g, lateral (select (now() at time zone 'utc')::date - g as d) x
 where g not between 40 and 43 and g <> 45  -- le jour 44 reste seul : dessiné en point
on conflict (day) do nothing;

-- Un mois d'IA : coût par usage, deux comptes près de leur plafond (4 $), un en perte.
insert into public.llm_usage (user_id, kind, backend, model, input_tokens, output_tokens, cost_usd, items, calls, created_at) values
  ('00000000-0000-4000-8000-00000000a001', 'rescore',      'sdk', 'claude-haiku-5-5', 0, 0, 8.40, 600, 420, now() - interval '2 days'),
  ('00000000-0000-4000-8000-00000000a001', 'cv_jury',      'sdk', 'claude-haiku-5-5', 0, 0, 2.81, 6, 6, now() - interval '1 day'),
  ('00000000-0000-4000-8000-00000000a003', 'rescore',      'sdk', 'claude-haiku-5-5', 0, 0, 3.10, 200, 150, now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000a003', 'requirements', 'sdk', 'claude-haiku-5-5', 0, 0, 0.42, 40, 40, now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000a004', 'cv_chat',      'sdk', 'claude-haiku-5-5', 0, 0, 4.20, 30, 30, now() - interval '4 days'),
  ('00000000-0000-4000-8000-00000000a002', 'mail_classify','sdk', 'claude-haiku-5-5', 0, 0, 0.96, 80, 80, now() - interval '5 days'),
  ('00000000-0000-4000-8000-00000000a005', 'capture_extract','sdk','claude-haiku-5-5', 0, 0, 0.35, 5, 5, now() - interval '1 day'),
  ('00000000-0000-4000-8000-00000000a0ff', 'rescore',      'sdk', 'claude-haiku-5-5', 0, 0, 1.00, 10, 10, now() - interval '1 day');

-- Échecs du mois, par cause.
insert into public.llm_job (user_id, kind, backend, status, attempts, finished_at, error_kind, last_error)
select '00000000-0000-4000-8000-00000000a001', k, 'sdk', 'failed', 3, now() - (n || ' hours')::interval, e, m
  from (values ('rescore', 'network', 'Connexion interrompue par le fournisseur', 2),
               ('rescore', 'network', 'Délai dépassé', 5),
               ('cv_jury', 'cap', 'Plafond du compte atteint', 9),
               ('requirements', 'unreadable', 'Annonce illisible', 30),
               ('rescore', null, 'Erreur inattendue', 50)) v(k, e, m, n);
-- Inscriptions laissées ouvertes : le compte non propriétaire du banc doit pouvoir se connecter (→ 404 sur /admin).
commit;
