-- Retour arrière de la migration 100 (job `rerank`). Rejouable.
--
-- PERTE : les jobs `rerank` de la file (demandes de recalcul, terminées ou non) sont
-- supprimés. Aucune note, aucun classement n'est touché : le recalcul planifié
-- (`rerank.py --all --scheduled`) continue de tourner après chaque scan.
-- À n'exécuter qu'après le retour arrière du code qui enfile ce type (l'app) et de celui
-- qui le lit (le worker) : sinon chaque changement de profil journalise un enfilement refusé.

delete from public.llm_job where kind = 'rerank' or backend = 'none';

delete from public.rate_limit_rule where scope = 'rerank';

alter table public.llm_job drop constraint if exists llm_job_no_llm_check;

alter table public.llm_job drop constraint if exists llm_job_kind_check;
alter table public.llm_job add constraint llm_job_kind_check
  check (kind in ('score','rescore','deadlines','requirements','apply_plan'));

alter table public.llm_job drop constraint if exists llm_job_backend_check;
alter table public.llm_job add constraint llm_job_backend_check
  check (backend in ('claude-cli','sdk'));

comment on column public.llm_job.backend is null;

-- `llm_job_enqueue` telle que la pose la migration 032.
create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.kairo_uid();
  v_job public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_backend text;
begin
  if v_uid is null then
    raise exception 'llm_job_enqueue : session sans utilisateur';
  end if;
  v_backend := case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end;
  if p_kind not in ('score','rescore','deadlines','requirements','apply_plan') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  if v_uid <> public.kairo_owner_id() and p_kind <> 'rescore' then
    raise exception 'llm_job_enqueue : type de job réservé au propriétaire (%)', p_kind;
  end if;
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity_user ou
                    where ou.user_id = v_uid and ou.score is not null
                      and ou.rule_action is distinct from 'drop'))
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

notify pgrst, 'reload schema';
