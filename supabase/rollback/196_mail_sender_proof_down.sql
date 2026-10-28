-- Retour arrière de la 196 (preuve de l'employeur par son domaine, rejeu). Les effets déjà posés
-- par un rejeu RESTENT (étapes, colonnes, cartes créées) : chacun s'annule dans Courrier, comme
-- avant. `mail_record` et `mail_discover` reprennent leur corps de la 155 et de la 176 (recopiés
-- tels quels) ; les workers tolèrent l'absence de la 196 (le rejeu est sauté, `sender_proof` est
-- ignoré par la base).
drop function if exists public.mail_redecide(uuid, jsonb, boolean);

create or replace function public.mail_record(p_user uuid, p_msg jsonb)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.mail_message;
  v_app     uuid := nullif(p_msg->>'application_id', '')::uuid;
  v_cands   uuid[] := coalesce(
              (select array_agg(distinct c::uuid) from jsonb_array_elements_text(
                 case when jsonb_typeof(p_msg->'candidates') = 'array' then p_msg->'candidates' else '[]'::jsonb end) c),
              '{}');
  v_reading text := p_msg->>'reading';
  v_step    text := nullif(p_msg->>'step', '');
  v_sure    boolean := coalesce((p_msg->>'sure')::boolean, false);
  v_why     text := nullif(p_msg->>'why', '');
  v_status  text;
  v_at      timestamptz;
  v_latest  timestamptz;
  v_fate    text;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if v_app is not null and not (v_app = any (v_cands)) then
    v_cands := v_cands || v_app;
  end if;
  if cardinality(v_cands) = 0 then
    raise exception using errcode = '22023', message = 'Un message sans candidature n''est pas gardé.';
  end if;
  if exists (select 1 from unnest(v_cands) c
             where not exists (select 1 from public.application a where a.id = c and a.user_id = p_user)) then
    raise exception using errcode = '42501', message = 'Cette candidature n''est pas à ce compte.';
  end if;
  if v_reading is null or v_reading not in ('ack', 'rejection', 'assessment', 'interview', 'offer', 'other') then
    raise exception using errcode = '22023', message = 'Lecture inconnue.';
  end if;
  -- Une lecture qui changerait le parcours sans citation retrouvée n'est jamais sûre.
  if v_reading not in ('ack', 'other') and nullif(btrim(p_msg->>'quote'), '') is null then
    v_sure := false;
    v_why := coalesce(v_why, 'reading');
  end if;
  if v_reading = 'other' then
    v_step := null;
  elsif v_step is null then
    v_step := (public.mail_steps_of(v_reading))[1];
  elsif not (v_step = any (public.mail_steps_of(v_reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour cette lecture.';
  end if;

  insert into public.mail_message (
    user_id, channel, message_key, received_at, sender_domain, subject, reading, quote,
    application_id, candidates, step, step_day, step_at, due_day, due_at, duration_min, platform,
    link, in_process, sure, fate, why
  ) values (
    p_user, p_msg->>'channel', lower(p_msg->>'message_key'), (p_msg->>'received_at')::timestamptz,
    lower(p_msg->>'sender_domain'), left(nullif(btrim(p_msg->>'subject'), ''), 200), v_reading,
    left(nullif(btrim(p_msg->>'quote'), ''), 300),
    -- Le rattachement n'est sûr que si le worker l'a dit ; sinon les candidatures possibles.
    v_app, v_cands, v_step,
    (p_msg->>'step_day')::date, (p_msg->>'step_at')::timestamptz,
    (p_msg->>'due_day')::date, (p_msg->>'due_at')::timestamptz,
    (p_msg->>'duration_min')::integer, left(nullif(btrim(p_msg->>'platform'), ''), 120),
    nullif(p_msg->>'link', ''),
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;

  if v_reading = 'other' then
    v_fate := 'noted';
  elsif v_app is null then
    v_fate := 'pending'; v_why := 'ambiguous';
  else
    select a.status into v_status from public.application a where a.id = v_app;
    v_at := coalesce(case when v_step in ('phone_screen', 'tech_interview', 'final_round')
                          then coalesce(v_row.step_at, (v_row.step_day::timestamp + time '12:00') at time zone 'UTC') end,
                     v_row.received_at);
    select max(e.occurred_at) into v_latest from public.application_event e
     where e.application_id = v_app and e.occurred_at <= now();
    if v_reading = 'ack' then
      if v_status <> 'saved' then v_fate := 'noted';
      elsif v_sure then v_fate := 'apply';
      else v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
      end if;
    elsif v_reading = 'offer' then
      v_fate := 'pending'; v_why := 'offer';
    elsif not v_sure then
      v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
    elsif v_status = 'saved' then
      v_fate := 'pending'; v_why := 'not_sent';
    elsif v_status not in ('applied', 'followed_up', 'replied', 'interview') then
      v_fate := 'pending'; v_why := 'not_live';
    elsif v_row.received_at < v_latest then
      v_fate := 'pending'; v_why := 'stale';
    elsif exists (select 1 from public.application_event e
                  where e.application_id = v_app and e.step = v_step
                    and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_at at time zone 'Europe/Zurich')::date) then
      v_fate := 'noted';
    else
      v_fate := 'apply';
    end if;
  end if;

  if v_fate = 'apply' then
    return public.mail_effect(v_row.id, v_app, v_step, 'kairo');
  end if;
  update public.mail_message m set fate = v_fate, why = case when v_fate = 'pending' then v_why end
   where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.mail_discover(p_user uuid, p_msg jsonb)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.mail_message;
  v_company text := left(nullif(btrim(p_msg->>'found_company'), ''), 200);
  v_title   text := left(nullif(btrim(p_msg->>'found_title'), ''), 300);
  v_offer   uuid := nullif(p_msg->>'found_offer', '')::uuid;
  v_proof   text := nullif(p_msg->>'found_proof', '');
  v_reading text := p_msg->>'reading';
  v_step    text := nullif(p_msg->>'step', '');
  v_sure    boolean := coalesce((p_msg->>'sure')::boolean, false);
  v_why     text := nullif(p_msg->>'why', '');
  v_at      timestamptz := (p_msg->>'received_at')::timestamptz;
  v_keys    text[];
  v_apps    uuid[];
  v_others  uuid[];
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if not public.mail_has_access(p_user) then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : rien ne se crée sans lui.';
  end if;
  if v_reading is null or v_reading not in ('ack', 'rejection', 'assessment', 'interview', 'offer') then
    raise exception using errcode = '22023', message = 'Un message qui ne parle d''aucune candidature n''est pas gardé.';
  end if;
  if v_company is null or public.company_key(v_company) = '' then
    raise exception using errcode = '22023', message = 'Une candidature trouvée nomme son employeur.';
  end if;
  if v_proof is not null and v_proof not in ('platform', 'domain') then
    raise exception using errcode = '22023', message = 'Preuve inconnue.';
  end if;
  if v_step is null then
    v_step := (public.mail_steps_of(v_reading))[1];
  elsif not (v_step = any (public.mail_steps_of(v_reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour cette lecture.';
  end if;

  select * into v_row from public.mail_message m
   where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
  if found then
    return v_row;
  end if;

  v_keys := public.mail_keys_of(p_user, v_company);
  -- L'offre : vue par ce compte, et de cet employeur ; sinon aucune.
  if v_offer is not null and not exists (
       select 1 from public.opportunity o
        where o.id = v_offer and public.company_key(o.company) = any (v_keys)
          and public.mail_offer_visible(p_user, o.id)) then
    v_offer := null;
  end if;
  -- Sans citation retrouvée, rien n'est sûr.
  if nullif(btrim(p_msg->>'quote'), '') is null then
    v_sure := false;
    v_why := coalesce(v_why, 'reading');
  end if;

  -- Déjà dans Kairo : le message s'y rattache comme s'il l'avait trouvée seul (155).
  v_apps := public.mail_same_candidature(p_user, v_keys, v_title, v_offer, v_at, v_reading);
  if cardinality(v_apps) > 0 then
    return public.mail_record(p_user,
      (p_msg - 'found_company' - 'found_title' - 'found_offer' - 'found_proof') || jsonb_build_object(
        'application_id', case when cardinality(v_apps) = 1 then v_apps[1] end,
        'candidates', to_jsonb(v_apps),
        'step', v_step,
        'sure', v_sure and v_proof is not null,
        'why', case when v_why = 'sender' then 'sender' when v_proof is null then 'domain' else v_why end));
  end if;
  -- Ses AUTRES candidatures chez cet employeur (un autre intitulé) : peut-être la même, mal
  -- nommée ; la personne choisit — l'y rattacher, ou l'ajouter. Jamais créée seule.
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = p_user and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
     order by a.updated_at desc limit 10);

  insert into public.mail_message (
    user_id, channel, message_key, received_at, sender_domain, subject, reading, quote,
    application_id, candidates, step, step_day, step_at, due_day, due_at, duration_min, platform,
    link, in_process, sure, fate, why, found_company, found_title, found_offer, found_proof
  ) values (
    p_user, p_msg->>'channel', lower(p_msg->>'message_key'), v_at,
    lower(p_msg->>'sender_domain'), left(nullif(btrim(p_msg->>'subject'), ''), 200), v_reading,
    left(nullif(btrim(p_msg->>'quote'), ''), 300),
    null, v_others, v_step,
    (p_msg->>'step_day')::date, (p_msg->>'step_at')::timestamptz,
    (p_msg->>'due_day')::date, (p_msg->>'due_at')::timestamptz,
    (p_msg->>'duration_min')::integer, left(nullif(btrim(p_msg->>'platform'), ''), 120),
    nullif(p_msg->>'link', ''),
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null,
    v_company, v_title, v_offer, v_proof
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;

  -- La raison d'attendre la personne, la plus grave d'abord ; aucune → créée seule.
  v_why := case
    when v_why = 'sender' then 'sender'
    when v_proof is null then 'domain'
    when not v_sure then coalesce(v_why, 'reading')
    when v_reading = 'offer' then 'offer'
    when cardinality(v_others) > 0 then 'other_post'
    when v_title is null then 'no_title'
  end;
  if v_why is null then
    begin
      return public.mail_found_create(v_row.id, v_title, v_step, 'kairo');
    exception when raise_exception then
      -- Plafond d'offres privées du compte atteint (030) : elle attend la personne, avec sa
      -- raison ; rien n'est perdu. Toute autre erreur remonte.
      if sqlerrm not like 'Tu as atteint la limite%' then
        raise;
      end if;
      v_why := 'limit';
    end;
  end if;
  update public.mail_message m set fate = 'pending', why = v_why, updated_at = now()
   where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

drop function if exists public.mail_found_settle(uuid, text);
drop function if exists public.mail_decide(uuid, text);

revoke all on function public.mail_record(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_discover(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mail_record(uuid, jsonb), public.mail_discover(uuid, jsonb) to service_role;

alter table public.mail_message drop constraint if exists mail_message_sender_proof_check;
alter table public.mail_message
  drop column if exists redecided_at,
  drop column if exists sender_proof;

notify pgrst, 'reload schema';
