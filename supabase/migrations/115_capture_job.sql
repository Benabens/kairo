-- =============================================================================
-- 115 — Capture du Réseau : la note part en file quand Gemini ne répond pas
--       (13/10/2026). Contrat : docs/LLM-ROUTING.md § « Capture ».
--
-- ADDITIVE et compatible avec le code en prod (qui n'enfile jamais ce type).
--
-- Incident du 13/10 : Gemini saturé (503 en rafale), la Capture rendait une fiche
-- minimale à remplir à la main. Vercel n'appelle aucune autre IA que Gemini : quand
-- Gemini échoue, la route enfile un job `capture_extract` et l'écran se complète
-- quand le worker a répondu — le Mac du propriétaire (backend `claude-cli`, son
-- abonnement), le worker Railway pour tout autre compte (backend `sdk`, quota du
-- compte et plafond global vérifiés AVANT l'appel).
--
--   kind    'capture_extract'  s'ajoute aux types de `llm_job` ;
--   result  jsonb              ce que le worker rend : `{"extraction": …}` ou
--                              `{"reason": "quota" | "cap" | "closed" | "expired" | "error"}`
--                              (quota : avec `retry_at`, la date de son renouvellement).
--
-- Une note de Capture parle de TIERS. Elle ne reste donc pas en file :
--   · elle n'entre que par `capture_job_enqueue`, qui la borne (6 000 caractères) et ne
--     garde du contexte que ce que le prompt lit — jamais un prompt, jamais un modèle ;
--     `llm_job_enqueue` ne connaît pas ce type ;
--   · une nouvelle note FERME la précédente du compte (un seul job ouvert par compte et
--     par type, index de la 018) et vide ce que ses jobs finis tenaient encore ;
--   · l'écran ferme son job dès qu'il a sa réponse ou qu'il n'attend plus
--     (`capture_job_close`) : note et extraction sont effacées de la ligne ;
--   · un écran fermé sans prévenir : `capture_job_purge` (worker, toutes les 5 minutes)
--     vide tout job de plus de 10 minutes et annule celui que personne n'attend plus —
--     15 minutes en file au plus. `last_error` reste : il ne porte jamais de contenu
--     (type de la panne, quota, routage sans adresse).
--
-- La cadence est bornée ICI (`rate_limit_hit`, 071, action `capture_job`), pas dans
-- l'app : un compte qui appelle la RPC à la main ne fait pas tourner le worker en boucle.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/115_capture_job_down.sql.
-- =============================================================================

alter table public.llm_job drop constraint if exists llm_job_kind_check;
alter table public.llm_job add constraint llm_job_kind_check
  check (kind in ('score','rescore','deadlines','requirements','apply_plan','rerank','capture_extract'));

alter table public.llm_job add column if not exists result jsonb;
comment on column public.llm_job.result is
  'Capture (115) : ce que le worker rend à l''écran qui attend — {"extraction": …} ou {"reason": …}. Effacé à la fermeture du job.';

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('capture_job', 30, 3600, 'Capture du Réseau : note mise en file quand Gemini ne répond pas')
on conflict (scope) do nothing;

create or replace function public.capture_job_enqueue(p_note text, p_context jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_note text := btrim(coalesce(p_note, ''));
  v_context jsonb := coalesce(p_context, '{}'::jsonb);
  v_today text := v_context ->> 'today_iso';
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'capture_job_enqueue : session requise' using errcode = '42501';
  end if;
  if v_note = '' or char_length(v_note) > 6000 then
    raise exception 'capture_job_enqueue : note vide ou trop longue (6 000 caractères au plus)'
      using errcode = '22023';
  end if;
  if v_today is null or v_today !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'capture_job_enqueue : date du jour attendue (AAAA-MM-JJ)' using errcode = '22023';
  end if;
  if not (select allowed from public.rate_limit_hit('capture_job')) then
    raise exception 'capture_job_enqueue : trop de notes en file, réessaie plus tard'
      using errcode = '54000';
  end if;
  -- Une seule lecture en cours par compte : la précédente n'est plus attendue par personne.
  update public.llm_job
     set status = 'failed', finished_at = now(), payload = '{}'::jsonb, result = null,
         last_error = 'remplacée par une nouvelle note'
   where user_id = v_uid and kind = 'capture_extract'
     and status in ('queued', 'waiting', 'running');
  update public.llm_job
     set payload = '{}'::jsonb, result = null
   where user_id = v_uid and kind = 'capture_extract'
     and (payload <> '{}'::jsonb or result is not null);
  insert into public.llm_job (user_id, kind, backend, payload)
  values (
    v_uid,
    'capture_extract',
    case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
    -- Le contexte du prompt, borné : rien d'autre de ce que le compte envoie n'est gardé.
    jsonb_build_object(
      'note', v_note,
      'today_iso', v_today,
      'today_label', left(coalesce(v_context ->> 'today_label', v_today), 80),
      'roster', left(coalesce(v_context ->> 'roster', ''), 24000),
      'tags', left(coalesce(v_context ->> 'tags', ''), 2000))
  )
  returning id into v_id;
  return v_id;
end
$$;
revoke all on function public.capture_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.capture_job_enqueue(text, jsonb) to authenticated;

create or replace function public.capture_job_close(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.llm_job
     set status = case when status in ('queued', 'waiting', 'running') then 'failed' else status end,
         last_error = case when status in ('queued', 'waiting', 'running') then 'fermée par le compte' else last_error end,
         finished_at = coalesce(finished_at, now()),
         payload = '{}'::jsonb,
         result = null
   where id = p_id and user_id = (select auth.uid()) and kind = 'capture_extract';
$$;
revoke all on function public.capture_job_close(uuid) from public, anon;
grant execute on function public.capture_job_close(uuid) to authenticated;

-- Ménage du worker (tous les comptes) : une note ne reste jamais plus de `p_minutes` en file.
create or replace function public.capture_job_purge(p_minutes integer default 15)
returns integer
language sql
security definer
set search_path = ''
as $$
  with swept as (
    update public.llm_job
       set status = case when status in ('queued', 'waiting', 'running') then 'failed' else status end,
           last_error = case when status in ('queued', 'waiting', 'running') then 'expirée : personne ne l''attend plus' else last_error end,
           finished_at = coalesce(finished_at, now()),
           payload = '{}'::jsonb,
           result = null
     where kind = 'capture_extract'
       and created_at < now() - make_interval(mins => greatest(coalesce(p_minutes, 15), 1))
       and (payload <> '{}'::jsonb or result is not null or status in ('queued', 'waiting', 'running'))
    returning 1
  )
  select count(*)::integer from swept;
$$;
revoke all on function public.capture_job_purge(integer) from public, anon, authenticated;
grant execute on function public.capture_job_purge(integer) to service_role;

notify pgrst, 'reload schema';
