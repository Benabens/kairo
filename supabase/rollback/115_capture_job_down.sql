-- Retour arrière de la migration 115 (job `capture_extract`). Rejouable.
--
-- PERTE : les jobs `capture_extract` de la file (lectures de notes, finies ou non) sont
-- supprimés. Aucune fiche, aucun contact n'est touché : la Capture n'écrit rien avant la
-- validation de la personne.
-- À n'exécuter qu'après le retour arrière du code qui enfile ce type (l'app) et de celui
-- qui le lit (le worker) : sinon chaque note que Gemini ne lit pas journalise un
-- enfilement refusé, et l'écran retombe sur la fiche minimale.

delete from public.llm_job where kind = 'capture_extract';

drop function if exists public.capture_job_purge(integer);
drop function if exists public.capture_job_close(uuid);
drop function if exists public.capture_job_enqueue(text, jsonb);

delete from public.rate_limit_rule where scope = 'capture_job';

alter table public.llm_job drop column if exists result;

alter table public.llm_job drop constraint if exists llm_job_kind_check;
alter table public.llm_job add constraint llm_job_kind_check
  check (kind in ('score','rescore','deadlines','requirements','apply_plan','rerank'));

notify pgrst, 'reload schema';
