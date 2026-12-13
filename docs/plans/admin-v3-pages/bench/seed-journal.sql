-- Banc admin v3, pages Support et Journal (base LOCALE kairo_rest, jamais la prod) : des gestes inventés
-- au journal, sur plusieurs jours et dans les trois familles (comptes, travaux, interrupteurs). Après les
-- semences du lot 5 (comptes a001 à a006, une suppression en cours, une arrêtée, un compte suspendu).
\set ON_ERROR_STOP 1
begin;
insert into public.admin_audit_log (at, actor, action, target_user, detail)
select now() - v.ago::interval, public.kairo_owner_id(), v.action, v.target::uuid, v.detail::jsonb
  from (values
    ('6 minutes',   'view_as_stop',   '00000000-0000-4000-8000-00000000a001', '{}'),
    ('14 minutes',  'view_as_start',  '00000000-0000-4000-8000-00000000a001', '{}'),
    ('70 minutes',  'gift_months',    '00000000-0000-4000-8000-00000000a002', '{"months": 1, "mode": "extend"}'),
    ('2 hours',     'switch_set',     null,                                   '{"name": "gmail_sync", "enabled": false}'),
    ('3 hours',     'job_replay',     '00000000-0000-4000-8000-00000000a006', '{"kind": "rescore"}'),
    ('1 day 1 hour',   'gift_months', '00000000-0000-4000-8000-00000000a005', '{"months": 3, "mode": "trial"}'),
    ('1 day 2 hours',  'job_replay',  '00000000-0000-4000-8000-00000000a001', '{"kind": "mail_classify"}'),
    ('1 day 2 hours 5 minutes', 'job_replay', '00000000-0000-4000-8000-00000000a002', '{"kind": "cv_jury"}'),
    ('1 day 4 hours',  'switch_set',  null,                                   '{"name": "ai_scoring", "enabled": true}'),
    ('2 days',      'account_delete', '00000000-0000-4000-8000-00000000a003', '{"result": "failed"}'),
    ('3 days 1 hour',  'view_as_stop',  '00000000-0000-4000-8000-00000000a002', '{}'),
    ('3 days 1 hour 9 minutes', 'view_as_start', '00000000-0000-4000-8000-00000000a002', '{}'),
    ('5 days',      'block',          '00000000-0000-4000-8000-00000000a004', '{}'),
    ('8 days',      'account_delete', '00000000-0000-4000-8000-0000000dead1', '{"result": "done"}'),
    ('9 days',      'unblock',        '00000000-0000-4000-8000-00000000a006', '{}'),
    ('10 days',     'block',          '00000000-0000-4000-8000-00000000a006', '{}'),
    ('12 days',     'gift_months',    '00000000-0000-4000-8000-00000000a001', '{"months": 2, "mode": "extend"}')
  ) v(ago, action, target, detail);
commit;
