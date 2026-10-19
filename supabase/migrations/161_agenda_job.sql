-- =============================================================================
-- 161 — Bilan collé dans la page Échéances : sa lecture passe par la file (20/10/2026).
--       Contrat : docs/LLM-ROUTING.md § « Bilan » ; lecture : scraper/agenda_extract.py.
--
-- ADDITIVE et compatible avec le code en prod (qui n'enfile jamais ce type).
--
-- Vercel n'appelle jamais de modèle (règle du dépôt) : la page enfile un job
-- `agenda_extract` et attend sa lecture — le Mac du propriétaire (backend `claude-cli`, son
-- abonnement), le worker Railway pour tout autre compte (backend `sdk`, quota du compte et
-- plafond global vérifiés AVANT l'appel), sur la voie rapide de la Capture.
--
--   kind    'agenda_extract'  s'ajoute aux types de `llm_job` SANS réécrire la liste : la
--                             contrainte est reconstruite à partir des types déjà admis
--                             (une autre migration, ex. le suivi des e-mails, peut en avoir
--                             ajouté un : il reste) ;
--   result  jsonb             (115) ce que le worker rend : `{"reading": …}` ou `{"reason": …}`.
--
-- Un bilan parle d'entreprises, d'entretiens et de refus : il ne reste pas en file.
--   · il n'entre que par `agenda_job_enqueue`, qui le borne (8 000 caractères) et ne garde
--     rien d'autre — ni prompt, ni modèle, ni date : le modèle ne fait que CITER, les dates
--     sont calculées par l'app à partir de ses citations (lib/agenda/when.ts) ;
--   · un nouveau bilan FERME le précédent du compte et vide ce que ses jobs finis tenaient ;
--   · l'écran ferme son job dès qu'il a sa lecture (`agenda_job_close`) : bilan et lecture
--     sont effacés de la ligne ;
--   · un écran fermé sans prévenir : `agenda_job_purge` (worker, avec le ménage de la
--     Capture) vide tout job de plus de 10 minutes.
--
-- La cadence est bornée ICI (`rate_limit_hit`, 071, action `agenda_job` : 20 par heure).
--
-- Suppose : 016/018 (llm_job), 071 (rate_limit), 115 (llm_job.result). Rejouable.
-- Retour arrière : supabase/rollback/161_agenda_job_down.sql.
-- =============================================================================

-- Le type s'ajoute aux types déjà admis, quels qu'ils soient. La contrainte peut être écrite
-- `kind in ('a', 'b')` (lue ARRAY['a'::text, …]) ou `kind = any ('{a,b}'::text[])` : on lit
-- les deux formes, et on la réécrit sous la première.
do $$
declare
  v_kinds text[];
begin
  select array_agg(distinct k order by k)
    into v_kinds
    from pg_constraint c,
         lateral regexp_matches(pg_get_constraintdef(c.oid), '''([^'']*)''', 'g') lit,
         lateral unnest(string_to_array(btrim(lit[1], '{}'), ',')) k
   where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check'
     and k ~ '^[a-z_]+$';
  if v_kinds is null then
    raise exception '161 : llm_job_kind_check introuvable ou illisible — rien n''est changé';
  end if;
  if not 'agenda_extract' = any (v_kinds) then
    v_kinds := array_append(v_kinds, 'agenda_extract'::text);
  end if;
  alter table public.llm_job drop constraint llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind in (%s))',
                 (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
end $$;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('agenda_job', 20, 3600, 'Échéances : bilan collé mis en file pour sa lecture')
on conflict (scope) do nothing;

create or replace function public.agenda_job_enqueue(p_text text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_text text := btrim(coalesce(p_text, ''), E' \t\r\n');
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'agenda_job_enqueue : session requise' using errcode = '42501';
  end if;
  if v_text = '' or char_length(v_text) > 8000 then
    raise exception 'agenda_job_enqueue : bilan vide ou trop long (8 000 caractères au plus)'
      using errcode = '22023';
  end if;
  if not (select allowed from public.rate_limit_hit('agenda_job')) then
    raise exception 'agenda_job_enqueue : trop de bilans en file, réessaie plus tard'
      using errcode = '54000';
  end if;
  -- Une seule lecture en cours par compte : la précédente n'est plus attendue par personne.
  update public.llm_job
     set status = 'failed', finished_at = now(), payload = '{}'::jsonb, result = null,
         last_error = 'remplacé par un nouveau bilan'
   where user_id = v_uid and kind = 'agenda_extract'
     and status in ('queued', 'waiting', 'running');
  update public.llm_job
     set payload = '{}'::jsonb, result = null
   where user_id = v_uid and kind = 'agenda_extract'
     and (payload <> '{}'::jsonb or result is not null);
  insert into public.llm_job (user_id, kind, backend, payload)
  values (
    v_uid,
    'agenda_extract',
    case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
    jsonb_build_object('text', v_text)
  )
  returning id into v_id;
  return v_id;
end
$$;
revoke all on function public.agenda_job_enqueue(text) from public, anon;
grant execute on function public.agenda_job_enqueue(text) to authenticated;

create or replace function public.agenda_job_close(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.llm_job
     set status = case when status in ('queued', 'waiting', 'running') then 'failed' else status end,
         last_error = case when status in ('queued', 'waiting', 'running') then 'fermé par le compte' else last_error end,
         finished_at = coalesce(finished_at, now()),
         payload = '{}'::jsonb,
         result = null
   where id = p_id and user_id = (select auth.uid()) and kind = 'agenda_extract';
$$;
revoke all on function public.agenda_job_close(uuid) from public, anon;
grant execute on function public.agenda_job_close(uuid) to authenticated;

-- Ménage du worker (tous les comptes) : un bilan ne reste jamais plus de `p_minutes` en file.
create or replace function public.agenda_job_purge(p_minutes integer default 10)
returns integer
language sql
security definer
set search_path = ''
as $$
  with swept as (
    update public.llm_job
       set status = case when status in ('queued', 'waiting', 'running') then 'failed' else status end,
           last_error = case when status in ('queued', 'waiting', 'running') then 'expiré : personne ne l''attend plus' else last_error end,
           finished_at = coalesce(finished_at, now()),
           payload = '{}'::jsonb,
           result = null
     where kind = 'agenda_extract'
       and created_at < now() - make_interval(mins => greatest(coalesce(p_minutes, 10), 1))
       and (payload <> '{}'::jsonb or result is not null or status in ('queued', 'waiting', 'running'))
    returning 1
  )
  select count(*)::integer from swept;
$$;
revoke all on function public.agenda_job_purge(integer) from public, anon, authenticated;
grant execute on function public.agenda_job_purge(integer) to service_role;

notify pgrst, 'reload schema';
