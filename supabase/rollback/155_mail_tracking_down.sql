-- Retour arrière de la 155 (suivi par e-mail). Le journal du courrier est perdu ; les étapes,
-- les échéances et « en process » déjà posés par des messages RESTENT (ce sont des lignes de la
-- timeline, de `echeance` et de `company_process`, désormais sans lien vers leur message). Le code
-- de l'app tolère les tables absentes ; le worker du Mac s'arrête en le disant.
drop function if exists public.mail_purge(integer);
drop function if exists public.mail_seen(uuid, text, timestamptz, text);
drop function if exists public.mail_undo(uuid);
drop function if exists public.mail_dismiss(uuid);
drop function if exists public.mail_apply(uuid, uuid, text);
drop function if exists public.mail_record(uuid, jsonb);
drop function if exists public.mail_candidates(uuid);
drop function if exists public.mail_effect(uuid, uuid, text, text);
drop table if exists public.mail_message;
drop table if exists public.mail_source;
drop function if exists public.mail_steps_of(text);
drop function if exists public.mail_kanban_of(text);

notify pgrst, 'reload schema';
