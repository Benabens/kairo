-- Revue du chantier backend LLM (27/09/2026) : une seule source pour la règle « propriétaire ».
-- Le RPC llm_job_enqueue (018) décidait le backend par llm_backend_for(email), qui recopie
-- l'adresse en dur de kairo_is_owner() (014). Il s'appuie désormais sur kairo_is_owner()
-- elle-même (même JWT, même règle) — plus d'adresse dupliquée dans l'enfilement.
-- Additif : `create or replace` du RPC, rien d'autre ne change ; llm_backend_for reste
-- disponible pour les autres lecteurs (llm_enqueue.py, diagnostics).
create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_backend text := case when public.kairo_is_owner() then 'claude-cli' else 'sdk' end;
begin
  if v_uid is null then
    raise exception 'llm_job_enqueue : session sans utilisateur';
  end if;
  if p_kind not in ('score','rescore','deadlines','requirements','apply_plan') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity
                    where score is not null and rule_action is distinct from 'drop'))
      into v_payload;
  end if;
  select * into v_job from public.llm_job
   where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
   order by created_at limit 1;
  if found then
    return v_job;
  end if;
  insert into public.llm_job (user_id, kind, payload, backend)
  values (v_uid, p_kind, v_payload, v_backend)
  on conflict (user_id, kind) where status in ('queued','waiting','running') do nothing
  returning * into v_job;
  if v_job.id is null then
    select * into v_job from public.llm_job
     where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
     order by created_at limit 1;
  end if;
  return v_job;
end
$$;
revoke all on function public.llm_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.llm_job_enqueue(text, jsonb) to authenticated, service_role;
