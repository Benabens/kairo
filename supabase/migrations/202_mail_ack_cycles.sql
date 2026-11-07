-- Accusés et invitations à un test : une carte Repéré/Wishlist devient Candidatée. Un intitulé
-- cité peut être la version courte de celui de la carte (au moins deux mots entiers), comme dans
-- le worker : « Trading Internship » rejoint « Summer Trading Internship » sans rapprochement flou.

create or replace function public.mail_same_candidature(
  p_user uuid, p_keys text[], p_title text, p_offer uuid, p_at timestamptz, p_reading text
) returns uuid[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(x.id order by x.updated_at desc), '{}')
  from (
    select a.id, a.updated_at
    from public.application a
    join public.opportunity o on o.id = a.opportunity_id
    cross join lateral (
      select public.mail_post_key(o.title) card, public.mail_post_key(p_title) cited
    ) k
    where a.user_id = p_user
      and (
        (p_offer is not null
         and (a.opportunity_id = p_offer or o.duplicate_of = p_offer
              or a.opportunity_id = (select o2.duplicate_of from public.opportunity o2 where o2.id = p_offer)))
        or (a.status <> 'ignored'
            and k.cited <> '' and public.company_key(o.company) = any (p_keys)
            and (k.card = k.cited
                 or (cardinality(string_to_array(k.cited, ' ')) >= 2
                     and (' ' || k.card || ' ') like ('% ' || k.cited || ' %'))
                 or (cardinality(string_to_array(k.card, ' ')) >= 2
                     and (' ' || k.cited || ' ') like ('% ' || k.card || ' %')))
            and (a.status = 'saved'
                 or abs(coalesce(a.applied_at, (a.created_at at time zone 'Europe/Zurich')::date)
                        - (p_at at time zone 'Europe/Zurich')::date) <= 31
                 or (p_reading <> 'ack'
                     and coalesce(a.applied_at, (a.created_at at time zone 'Europe/Zurich')::date)
                         between ((p_at at time zone 'Europe/Zurich') - interval '6 months')::date
                             and (p_at at time zone 'Europe/Zurich')::date)))
      )
    order by a.updated_at desc
    limit 10
  ) x
$$;

-- Après un refus, un accusé plus récent ouvre un nouveau cycle sur la même carte. Les accusés
-- concernés déjà notés sont remis dans le rejeu, sans créer de seconde carte.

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

  if v_row.reading = 'other' then
    v_fate := 'noted';
  elsif v_row.application_id is null then
    if v_row.reading = 'ack' and not exists (
      select 1 from public.application a
       where a.id = any (v_row.candidates) and a.status in ('saved', 'ignored', 'rejected', 'ghosted')
    ) then v_fate := 'noted';
    else v_fate := 'pending'; v_why := 'ambiguous'; end if;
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

-- Le rejeu 200 ne reprend que les lignes en attente. Réarme les accusés que l'ancienne règle a
-- notés alors qu'une carte Repéré/Refusé pouvait devoir repartir ; la décision ci-dessus tranche.
update public.mail_message m set fate = 'pending', why = 'ambiguous', tries = 0,
  next_try_at = now(), updated_at = now()
where m.reading = 'ack' and m.fate = 'noted' and (
  exists (select 1 from public.application a where a.id = m.application_id
           and a.status in ('ignored', 'rejected', 'ghosted'))
  or exists (select 1 from unnest(m.candidates) c join public.application a on a.id = c
              where a.status in ('ignored', 'rejected', 'ghosted'))
);
