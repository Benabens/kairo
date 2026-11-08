-- Gmail révoqué/expiré : un incident durable et un seul e-mail à la personne.
-- Le corps d'un e-mail Gmail n'entre jamais ici. Retour : rollback/206_mail_gmail_incident_down.sql.
alter table public.mail_gmail
  add column if not exists incident_started_at timestamptz,
  add column if not exists incident_notified_at timestamptz;

create or replace function public.mail_gmail_incident_state() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.reconnect and not old.reconnect then
    new.incident_started_at := now();
    new.incident_notified_at := null;
  elsif not new.reconnect and old.reconnect then
    new.incident_started_at := null;
    new.incident_notified_at := null;
  end if;
  return new;
end $$;

drop trigger if exists mail_gmail_incident_state on public.mail_gmail;
create trigger mail_gmail_incident_state before update of reconnect on public.mail_gmail
  for each row execute function public.mail_gmail_incident_state();

create or replace function public.mail_gmail_incident_claim(p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_email text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.mail_gmail g set incident_notified_at = now()
   where g.user_id = p_user and g.reconnect and g.incident_started_at is not null
     and g.incident_notified_at is null
  returning (select u.email from auth.users u where u.id = g.user_id) into v_email;
  return case when v_email is null then null else jsonb_build_object(
    'email', v_email,
    'incident', (select g.incident_started_at from public.mail_gmail g where g.user_id = p_user)
  ) end;
end $$;

create or replace function public.mail_gmail_incident_release(p_user uuid, p_incident timestamptz)
returns void language sql volatile security definer set search_path = '' as $$
  update public.mail_gmail g set incident_notified_at = null
   where g.user_id = p_user and g.reconnect and g.incident_started_at = p_incident
$$;

revoke all on function public.mail_gmail_incident_state(), public.mail_gmail_incident_claim(uuid),
  public.mail_gmail_incident_release(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.mail_gmail_incident_claim(uuid),
  public.mail_gmail_incident_release(uuid, timestamptz) to service_role;
