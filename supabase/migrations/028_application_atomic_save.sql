-- Une candidature canonique par opportunité, sans suppression lors de deux
-- créations concurrentes. L'advisory lock couvre aussi le cas « aucune ligne »
-- que SELECT ... FOR UPDATE ne peut pas verrouiller.
create or replace function public.application_save(
  p_row jsonb,
  p_expected_updated_at timestamptz default null
)
returns setof public.application
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_current public.application%rowtype;
  v_id uuid := (p_row->>'id')::uuid;
  v_opportunity_id uuid := (p_row->>'opportunity_id')::uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_opportunity_id::text, 0));

  select * into v_current
  from public.application
  where opportunity_id = v_opportunity_id
  for update;

  if found and v_current.id <> v_id then
    -- La première session reste canonique. Ne jamais la remplacer : activity,
    -- application_event et dossier continuent tous de pointer vers cette ligne.
    return next v_current;
    return;
  end if;

  if found and p_expected_updated_at is not null
     and v_current.updated_at <> p_expected_updated_at then
    raise exception using
      errcode = '40001',
      message = 'Cette candidature a été modifiée dans une autre session. Recharge-la avant de réessayer.';
  end if;

  insert into public.application (
    id, opportunity_id, status, applied_at, last_contact_at, next_action,
    next_action_date, notes, apply_status, dossier, dossier_previous,
    dossier_hash, approved_at, submitted_at, apply_error, captures,
    current_step, next_due_at
  ) values (
    v_id, v_opportunity_id, p_row->>'status', (p_row->>'applied_at')::date,
    (p_row->>'last_contact_at')::date, p_row->>'next_action',
    (p_row->>'next_action_date')::date, p_row->>'notes', p_row->>'apply_status',
    -- Un `null` JSON doit devenir un NULL SQL (dossier abandonné), pas la valeur jsonb 'null'.
    nullif(p_row->'dossier', 'null'::jsonb), nullif(p_row->'dossier_previous', 'null'::jsonb),
    p_row->>'dossier_hash',
    (p_row->>'approved_at')::timestamptz, (p_row->>'submitted_at')::timestamptz,
    p_row->>'apply_error', coalesce(nullif(p_row->'captures', 'null'::jsonb), '[]'::jsonb),
    p_row->>'current_step', (p_row->>'next_due_at')::timestamptz
  )
  on conflict (id) do update set
    status = excluded.status, applied_at = excluded.applied_at,
    last_contact_at = excluded.last_contact_at, next_action = excluded.next_action,
    next_action_date = excluded.next_action_date, notes = excluded.notes,
    apply_status = excluded.apply_status, dossier = excluded.dossier,
    dossier_previous = case when p_row ? 'dossier_previous' then excluded.dossier_previous else application.dossier_previous end,
    dossier_hash = excluded.dossier_hash,
    approved_at = excluded.approved_at, submitted_at = excluded.submitted_at,
    apply_error = excluded.apply_error, captures = excluded.captures,
    current_step = excluded.current_step, next_due_at = excluded.next_due_at
  returning * into v_current;

  return next v_current;
end;
$$;

-- `anon` reçoit EXECUTE par les privilèges par défaut de Supabase : le retirer nommément.
revoke all on function public.application_save(jsonb, timestamptz) from public, anon;
grant execute on function public.application_save(jsonb, timestamptz) to authenticated, service_role;

comment on function public.application_save(jsonb, timestamptz) is
  'Atomic canonical application save; preserves the winner and rejects stale edits.';
