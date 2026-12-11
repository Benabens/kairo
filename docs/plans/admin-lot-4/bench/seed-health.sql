-- Banc admin lot 4 (base LOCALE kairo_rest, jamais la prod) : de quoi remplir l'onglet Santé et la palette.
-- Après seed.sql (scripts/opening). Heures en UTC, calculées depuis l'heure du banc : la sauvegarde est
-- en retard (la sentinelle l'a vue), le reste à l'heure ; une file avec un travail bloqué ; des échecs
-- par cause ; le quota à 62 % ; le courrier coupé ; une suppression en cours, une arrêtée ; un suspendu.
\set ON_ERROR_STOP 1
begin;
set local time zone 'UTC';
update public.kairo_config set signup_open = true where true;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000a001', 'lea.martin@example.org', '{"full_name": "Léa Martin"}'),
  ('00000000-0000-4000-8000-00000000a002', 'hugo.bernard@example.org', '{}'),
  ('00000000-0000-4000-8000-00000000a003', 'ines.petit@example.org', '{}'),
  ('00000000-0000-4000-8000-00000000a004', 'noah.durand@example.org', '{"full_name": "Noah Durand"}'),
  ('00000000-0000-4000-8000-00000000a005', 'chloe.leroy@example.org', '{}'),
  ('00000000-0000-4000-8000-00000000a006', 'lucas.moreau@example.org', '{}'),
  ('00000000-0000-4000-8000-00000000a0ff', 'sentinelle@example.org', '{}')
on conflict (id) do nothing;
insert into public.kairo_internal_account (user_id, label) values ('00000000-0000-4000-8000-00000000a0ff', 'sentinelle')
on conflict do nothing;
-- Des abonnés (les travaux rejoués doivent avoir l'accès).
insert into public.subscription (user_id, plan, status, amount_cents, "interval", gift, started_at, current_period_end)
select id, 'pro', 'active', 900, 'month', false, now() - interval '40 days', now() + interval '20 days'
  from auth.users where email in ('lea.martin@example.org', 'hugo.bernard@example.org', 'ines.petit@example.org',
                                  'chloe.leroy@example.org', 'lucas.moreau@example.org')
on conflict do nothing;

-- Créneaux du jour (UTC) : le dernier passé de chaque tâche.
create temp table slot as
select date_trunc('day', now()) + interval '6 hours 0 min 30 s' as scan,
       (select max(t) from unnest(array[8, 11, 14, 17, 20]) h,
               lateral (select date_trunc('day', now()) + make_interval(hours => h, mins => 23, secs => 40) as t) x
         where t <= now()) as season,
       date_trunc('day', now()) + interval '8 hours 16 min' as digest,
       case when date_trunc('hour', now()) + interval '17 min 20 s' <= now()
            then date_trunc('hour', now()) + interval '17 min 20 s'
            else date_trunc('hour', now()) - interval '42 min 40 s' end as sentinel,
       date_trunc('week', now()) + interval '5 hours 23 min 10 s' as models;

-- Le scan du matin et une passe de la journée, lancés par le cron ; un scan manuel plus récent (ignoré).
insert into public.scrape_run (started_at, finished_at, trigger, new_count, source_metrics)
select scan, scan + interval '14 min', 'cron', 37, '{}'::jsonb from slot
union all select season, season + interval '6 min', 'cron', 4, '{"scope": "season"}'::jsonb from slot where season is not null
union all select now() - interval '20 min', now() - interval '18 min', 'manual', 2, '{}'::jsonb from slot;

-- La sentinelle : la sauvegarde a sauté son créneau ; âges mesurés de la sauvegarde et de la veille.
insert into public.sentinel_run (started_at, finished_at, ok, steps)
select sentinel, sentinel + interval '40 s', false, jsonb_build_array(
         jsonb_build_object('id', 'services', 'status', 'ok', 'label', 'Services', 'ms', 210, 'detail', 'app et MCP répondent.'),
         jsonb_build_object('id', 'crons', 'status', 'fail', 'label', 'Crons Railway', 'ms', 640,
           'detail', 'kairo-backup n''a pas tourné au créneau du ' || to_char(date_trunc('day', now()) + interval '2 hours 40 min', 'YYYY-MM-DD HH24:MI')
                     || ' UTC (dernier passage : ' || to_char(date_trunc('day', now()) - interval '1 day' + interval '2 hours 40 min', 'YYYY-MM-DD HH24:MI') || ')',
           'metrics', jsonb_build_object(
             'kairo_backup_age_min', floor(extract(epoch from sentinel - (date_trunc('day', now()) - interval '1 day' + interval '2 hours 40 min')) / 60),
             'kairo_models_watch_age_min', greatest(0, floor(extract(epoch from sentinel - models) / 60)))))
  from slot;

-- Le résumé du matin date son relevé du quota ; cycle commencé le 13.
update public.kairo_config set sober_mode = false, quota_guard = jsonb_build_object(
  'cycle', to_char(case when extract(day from now()) >= 13 then date_trunc('month', now()) + interval '12 days'
                        else date_trunc('month', now()) - interval '1 month' + interval '12 days' end, 'YYYY-MM-DD'),
  'at', to_char((select digest from slot), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'alerted', '[50]'::jsonb,
  'last', jsonb_build_object('EGRESS', jsonb_build_object('ratio', 0.62, 'projected', 0.91),
                             'LOG_INGESTION', jsonb_build_object('ratio', 0.12, 'projected', 0.2)))
 where true;

-- La file de l'IA : deux en file, un en cours, un bloqué (en cours depuis 2 h, API).
insert into public.llm_job (user_id, kind, backend, status, created_at, run_after, started_at)
values ('00000000-0000-4000-8000-00000000a001', 'rescore', 'sdk', 'queued', now() - interval '25 min', now() - interval '25 min', null),
       ('00000000-0000-4000-8000-00000000a002', 'rescore', 'sdk', 'queued', now() - interval '4 min', now() - interval '4 min', null),
       ('00000000-0000-4000-8000-00000000a003', 'rescore', 'sdk', 'running', now() - interval '2 min', now() - interval '2 min', now() - interval '1 min'),
       ('00000000-0000-4000-8000-00000000a005', 'rescore', 'sdk', 'running', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours');

-- Échecs sur 14 jours, par cause ; un d'il y a 20 jours (hors fenêtre).
insert into public.llm_job (user_id, kind, backend, status, attempts, created_at, finished_at, error_kind, last_error)
select (array['00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000a006']::uuid[])[1 + g % 3],
       'rescore', 'sdk', 'failed', 3, now() - make_interval(days => g), now() - make_interval(days => g), k, 'erreur simulée (banc)'
  from (values (1, 'network'), (2, 'network'), (3, 'network'), (4, 'network'), (5, 'network'),
               (2, 'quota'), (6, 'quota'), (8, 'quota'),
               (3, 'unreadable'), (9, null), (20, 'network')) v(g, k);

-- Interrupteurs : le courrier coupé, avec sa raison.
update public.kairo_switch set enabled = false, reason = 'quota Gmail atteint', updated_at = now() - interval '3 hours'
 where name = 'gmail_sync';

-- Support : une suppression en cours, une arrêtée ; un compte suspendu.
insert into public.account_deletion (account_id, actor, started_at) values
  ('00000000-0000-4000-8000-00000000a005', 'self', now() - interval '4 min'),
  ('00000000-0000-4000-8000-00000000a003', 'owner', now() - interval '2 days')
on conflict (account_id) do nothing;
insert into public.account_block (user_id, reason, blocked_at) values
  ('00000000-0000-4000-8000-00000000a004', 'paiements contestés', now() - interval '5 days')
on conflict (user_id) do nothing;
commit;
