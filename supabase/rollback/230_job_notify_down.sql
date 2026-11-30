-- Retour arrière de la 230 (réveil des workers par NOTIFY) : les workers reviennent au filet de
-- 5 minutes (connexion d'écoute toujours là, plus rien n'y est envoyé) — couper aussi
-- KAIRO_LISTEN_DB_URL pour retrouver l'ancien sondage serré.
drop trigger if exists llm_job_notify_insert on public.llm_job;
drop trigger if exists llm_job_notify_update on public.llm_job;
drop trigger if exists copilot_task_notify_insert on public.copilot_task;
drop trigger if exists copilot_task_notify_update on public.copilot_task;
drop trigger if exists apply_job_notify_insert on public.apply_job;
drop trigger if exists apply_job_notify_update on public.apply_job;
drop function if exists public.kairo_job_notify();
