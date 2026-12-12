-- Banc admin lot 5 (base LOCALE kairo_rest, jamais la prod) : de quoi remplir le parcours des inscrits et
-- la table des travaux au téléphone. Après seed.sql (scripts/opening), seed-money.sql (lot 3) et
-- seed-health.sql (lot 4). Les neuf comptes inventés s'inscrivent sur 10 semaines ; certains remplissent
-- leur profil, gardent une offre, candidatent, relient Claude. Un échec à l'erreur très longue (sans espace)
-- vérifie que la ligne empilée ne déborde pas à 390 px.
\set ON_ERROR_STOP 1
begin;
update auth.users u set created_at = now() - make_interval(days => v.d)
  from (values ('00000000-0000-4000-8000-00000000a001'::uuid, 68), ('00000000-0000-4000-8000-00000000a002'::uuid, 61),
               ('00000000-0000-4000-8000-00000000a003'::uuid, 47), ('00000000-0000-4000-8000-00000000a004'::uuid, 40),
               ('00000000-0000-4000-8000-00000000a005'::uuid, 33), ('00000000-0000-4000-8000-00000000a006'::uuid, 19),
               ('00000000-0000-4000-8000-00000000a007'::uuid, 12), ('00000000-0000-4000-8000-00000000a008'::uuid, 9),
               ('00000000-0000-4000-8000-00000000a009'::uuid, 2)) v(id, d)
 where u.id = v.id;

insert into public.profile (user_id, onboarded_at)
select id, now() - interval '1 day' from auth.users
 where id in ('00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000a003',
              '00000000-0000-4000-8000-00000000a004', '00000000-0000-4000-8000-00000000a005', '00000000-0000-4000-8000-00000000a007')
on conflict (user_id) do update set onboarded_at = excluded.onboarded_at;

-- Une offre gardée (une candidature en cours), dont deux envoyées.
insert into public.application (user_id, opportunity_id, status, applied_at)
select u, (select id from public.opportunity where dedupe_hash = 'sim-open-3'), s, a
  from (values ('00000000-0000-4000-8000-00000000a001'::uuid, 'applied', now() - interval '3 days'),
               ('00000000-0000-4000-8000-00000000a002'::uuid, 'saved', null::timestamptz),
               ('00000000-0000-4000-8000-00000000a005'::uuid, 'applied', now() - interval '1 day'),
               ('00000000-0000-4000-8000-00000000a007'::uuid, 'saved', null)) v(u, s, a);

-- Abonnés passés par Stripe (l'étape « Abonnés » de kairo_funnel lit stripe_subscription_id).
update public.subscription set stripe_subscription_id = 'sub_banc_' || right(user_id::text, 4)
 where user_id in ('00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000a005');

insert into auth.oauth_consents (user_id) values ('00000000-0000-4000-8000-00000000a001');

insert into public.llm_job (user_id, kind, backend, status, attempts, created_at, finished_at, error_kind, last_error)
values ('00000000-0000-4000-8000-00000000a002', 'rescore', 'sdk', 'failed', 3, now() - interval '6 hours', now() - interval '5 hours',
        'unreadable', 'https://boards.example.com/jobs/une-adresse-tres-longue-sans-aucune-espace-pour-voir-si-la-ligne-empilee-tient-dans-390-px');
commit;
