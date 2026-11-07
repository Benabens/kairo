drop function if exists public.mail_gmail_incident_claim(uuid);
drop function if exists public.mail_gmail_incident_release(uuid, timestamptz);
drop trigger if exists mail_gmail_incident_state on public.mail_gmail;
drop function if exists public.mail_gmail_incident_state();
alter table public.mail_gmail drop column if exists incident_notified_at;
alter table public.mail_gmail drop column if exists incident_started_at;
