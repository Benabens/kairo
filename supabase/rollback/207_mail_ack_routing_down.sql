-- Restaurer les définitions de la migration 202.
drop function if exists public.mail_is_incomplete_subject(text);
alter table public.mail_message drop constraint if exists mail_message_why_check;
alter table public.mail_message add constraint mail_message_why_check check (why is null or why in
  ('ambiguous', 'sender', 'domain', 'reading', 'not_live', 'not_sent', 'stale', 'offer',
   'no_title', 'other_post', 'limit'));
\ir ../migrations/202_mail_ack_cycles.sql
