-- Les accusés authentifiés qui citent explicitement un autre poste créent sa candidature,
-- même quand le compte suit déjà l'employeur. Sans intitulé et avec plusieurs cartes, jamais
-- de choix silencieux : la personne reçoit toutes les possibilités.

alter table public.mail_message drop constraint if exists mail_message_why_check;
alter table public.mail_message add constraint mail_message_why_check check (why is null or why in
  ('ambiguous', 'sender', 'domain', 'reading', 'not_live', 'not_sent', 'stale', 'offer',
   'no_title', 'other_post', 'limit', 'incomplete'));

create or replace function public.mail_is_incomplete_subject(p_subject text) returns boolean
language sql immutable
set search_path = ''
as $$
  select extensions.unaccent(lower(coalesce(p_subject, ''))) ~
    '(application is incomplete|candidature (est )?incomplete|bewerbung ist unvollstandig|solicitud esta incompleta|candidatura e incompleta|sollicitatie is onvolledig|candidatura esta incompleta)'
$$;

create or replace function public.mail_decide(p_id uuid, p_why text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.mail_message; v_status text; v_at timestamptz; v_latest timestamptz;
  v_live boolean; v_known boolean; v_fate text; v_why text := p_why; v_rejected_at timestamptz;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found then raise exception using errcode = '42501', message = 'Message introuvable.'; end if;
  if public.mail_is_incomplete_subject(v_row.subject) and v_row.application_id is not null then
    select a.status into v_status from public.application a where a.id = v_row.application_id;
    update public.application a set status = 'saved', current_step = 'wishlist', applied_at = null
      where a.id = v_row.application_id;
    update public.mail_message m set fate = 'pending', why = 'incomplete', decided_by = 'kairo',
      before = jsonb_build_object('status', v_status), next_try_at = null, updated_at = now()
      where m.id = v_row.id returning * into v_row;
    return v_row;
  elsif v_row.reading = 'other' then
    v_fate := 'noted';
  elsif v_row.application_id is null then
    -- Un rattachement ambigu reste visible, même pour un accusé de cartes déjà envoyées.
    v_fate := 'pending'; v_why := 'ambiguous';
  else
    select a.status into v_status from public.application a where a.id = v_row.application_id;
    v_at := coalesce(case when v_row.step in ('phone_screen', 'tech_interview', 'final_round')
                          then coalesce(v_row.step_at, (v_row.step_day::timestamp + time '12:00') at time zone 'UTC') end,
                     v_row.received_at);
    select max(e.occurred_at) into v_latest from public.application_event e
     where e.application_id = v_row.application_id and e.occurred_at <= now();
    select max(e.occurred_at) into v_rejected_at from public.application_event e
     where e.application_id = v_row.application_id and e.step = 'rejected' and e.occurred_at <= now();
    v_live := v_status in ('applied', 'followed_up', 'replied', 'interview')
      or (v_row.reading = 'rejection' and v_status in ('rejected', 'ghosted')
          and not exists (select 1 from public.application_event e
                           where e.application_id = v_row.application_id and e.step = 'rejected'));
    v_known := exists (
      select 1 from public.application_event e where e.application_id = v_row.application_id
       and e.step = v_row.step
       and (e.occurred_at at time zone 'Europe/Zurich')::date >= (v_at at time zone 'Europe/Zurich')::date);
    if v_row.reading = 'ack' then
      if v_status in ('saved', 'ignored')
         or (v_status in ('rejected', 'ghosted') and v_rejected_at is not null
             and v_row.received_at > v_rejected_at) then
        if v_row.sure then v_fate := 'apply';
        else v_fate := 'pending'; v_why := coalesce(v_why, 'reading'); end if;
      elsif v_status in ('rejected', 'ghosted') and v_rejected_at is null then
        v_fate := 'pending'; v_why := 'not_live';
      else v_fate := 'noted'; end if;
    elsif v_row.reading = 'offer' then v_fate := 'pending'; v_why := 'offer';
    elsif v_row.reading = 'assessment' and v_status in ('saved', 'ignored') then
      if v_row.sure then v_fate := 'apply';
      else v_fate := 'pending'; v_why := coalesce(v_why, 'reading'); end if;
    elsif not v_row.sure then v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
    elsif v_status in ('saved', 'ignored') then v_fate := 'pending'; v_why := 'not_sent';
    elsif v_row.reading = 'rejection' and v_status = 'rejected' and not v_live then v_fate := 'noted';
    elsif (not v_live or v_row.received_at < v_latest) and v_known then v_fate := 'noted';
    elsif not v_live then v_fate := 'pending'; v_why := 'not_live';
    elsif v_row.received_at < v_latest then v_fate := 'pending'; v_why := 'stale';
    elsif exists (select 1 from public.application_event e where e.application_id = v_row.application_id
                   and e.step = v_row.step
                   and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_at at time zone 'Europe/Zurich')::date)
      then v_fate := 'noted';
    else v_fate := 'apply'; end if;
  end if;
  if v_fate = 'apply' then return public.mail_effect(v_row.id, v_row.application_id, v_row.step, 'kairo'); end if;
  update public.mail_message m set fate = v_fate,
    why = case when v_fate = 'pending' then v_why end, updated_at = now() where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.mail_found_settle(p_id uuid, p_why text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.mail_message; v_keys text[]; v_others uuid[]; v_same uuid[]; v_pick uuid;
  v_why text; v_cited boolean;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found or v_row.found_company is null then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  v_keys := public.mail_found_keys(v_row.user_id, v_row.found_company, v_row.found_keys);
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = v_row.user_id and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
     order by a.updated_at desc limit 10);
  update public.mail_message m set candidates = v_others where m.id = p_id;
  v_cited := v_row.found_title is not null and not v_row.title_guess;
  v_same := array(select x from unnest(v_others) x where exists (
    select 1 from public.application_event e where e.application_id = x and e.step = v_row.step
      and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_row.received_at at time zone 'Europe/Zurich')::date));
  if cardinality(v_same) = 1 then
    v_pick := v_same[1];
  elsif not v_cited and cardinality(v_others) > 0 then
    v_same := array(select x from unnest(v_others) x where exists (
      select 1 from public.application_event e where e.application_id = x and e.step = v_row.step
        and (e.occurred_at at time zone 'Europe/Zurich')::date >= (v_row.received_at at time zone 'Europe/Zurich')::date));
    v_pick := case when cardinality(v_same) = 1 then v_same[1]
                   when cardinality(v_others) = 1 then v_others[1] end;
    if v_pick is null then
      update public.mail_message m set application_id = null, candidates = v_others,
        found_company = null, found_title = null, found_offer = null, found_proof = null,
        title_guess = false, sure = m.sure and m.found_proof is not null where m.id = p_id;
      return public.mail_decide(p_id, 'ambiguous');
    end if;
  end if;
  if v_pick is not null then
    update public.mail_message m set application_id = v_pick, candidates = v_others,
      found_company = null, found_title = null, found_offer = null, found_proof = null,
      title_guess = false, sure = m.sure and m.found_proof is not null where m.id = p_id;
    return public.mail_decide(p_id, case when p_why = 'sender' then 'sender'
      when v_row.found_proof is null then 'domain' else p_why end);
  end if;
  v_why := case
    when p_why = 'sender' then 'sender'
    when v_row.found_proof is null then 'domain'
    when not v_row.sure then coalesce(p_why, 'reading')
    when v_row.reading = 'offer' then 'offer'
    -- Un accusé sûr avec son intitulé est une nouvelle candidature, même chez une firme suivie.
    when cardinality(v_others) > 0 and not (v_row.reading = 'ack' and v_cited) then 'other_post'
    when v_row.found_title is null then 'no_title'
  end;
  if v_why is null then
    begin
      return public.mail_found_create(p_id, v_row.found_title, v_row.step, 'kairo');
    exception when raise_exception then
      if sqlerrm not like 'Tu as atteint la limite%' then raise; end if;
      v_why := 'limit';
    end;
  end if;
  update public.mail_message m set fate = 'pending', why = v_why, updated_at = now()
   where m.id = p_id returning * into v_row;
  return v_row;
end $$;

revoke all on function public.mail_decide(uuid, text), public.mail_found_settle(uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.mail_is_incomplete_subject(text)
  from public, anon, authenticated, service_role;

-- Les anciennes décisions « noté » ne sont normalement pas rejouées. Réarme seulement les
-- trois formes corrigées par cette migration ; le worker recalcule ensuite le rattachement.
update public.mail_message m set fate = 'pending', why = 'ambiguous', tries = 0,
  next_try_at = now(), updated_at = now()
where m.reading = 'ack' and m.fate = 'noted' and (
  public.mail_is_incomplete_subject(m.subject)
  or coalesce(m.subject, '') ~* '\mJR[0-9]{5,}\M'
  or btrim(lower(m.subject)) = 'application received'
);
notify pgrst, 'reload schema';
