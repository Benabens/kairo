-- Retour arrière de la migration 198 (« Mon CV » : Discussion, Matériaux, Crible, Révision).
-- Rejouable.
--
-- PERTE : les Discussions des Lignes (messages, Matériaux envoyés depuis Claude, Fiches rangées
-- par Kairo), les Cribles (Adaptations sans offre), les traces des Cribles appliqués, verdicts
-- et ordres de bataille des Jurys, et les jobs `cv_chat` de la file. Ce que la personne a écrit
-- elle-même dans sa Fiche (`cv_line.sheet`, 165), son CV de base (`cv_line`) et les Adaptations
-- d'une offre (179) ne sont pas touchés — un Crible APPLIQUÉ reste appliqué : défaire d'abord
-- par « Annuler l'application » si besoin. À n'exécuter qu'après le retour arrière du code qui
-- lit ces tables (app, worker, MCP).

delete from public.llm_job where kind = 'cv_chat';

drop function if exists public.cv_base_revert(uuid);
drop function if exists public.cv_base_apply(uuid, jsonb);
drop function if exists public.cv_line_state(public.cv_line);
drop function if exists public.cv_review_request();
drop function if exists public.cv_targets_of(uuid);
drop function if exists public.cv_chat_retry(uuid);
drop function if exists public.cv_material_add(uuid, text, text, text);
drop function if exists public.cv_chat_send(uuid, text, text);
drop function if exists public.cv_chat_guard(uuid, text);
drop function if exists public.cv_chat_queue(uuid, uuid);
drop function if exists public.cv_chat_enqueue(uuid);
drop function if exists public.cv_line_message_cap() cascade;
delete from public.rate_limit_rule where scope in ('cv_chat', 'cv_material');

drop table if exists public.cv_base_revision;
drop table if exists public.cv_line_chat;
drop table if exists public.cv_line_message;

-- Le Crible n'a pas d'offre : il part avec la colonne qui le distingue.
delete from public.cv_adaptation where opportunity_id is null;
drop index if exists public.cv_adaptation_one_base;
alter table public.cv_adaptation drop constraint if exists cv_adaptation_scope_offer;
alter table public.cv_adaptation drop constraint if exists cv_adaptation_scope_check;
alter table public.cv_adaptation drop constraint if exists cv_adaptation_targets_check;
alter table public.cv_adaptation drop constraint if exists cv_adaptation_verdicts_check;
alter table public.cv_adaptation drop constraint if exists cv_adaptation_battle_check;
alter table public.cv_adaptation alter column opportunity_id set not null;
alter table public.cv_adaptation drop column if exists scope;
alter table public.cv_adaptation drop column if exists targets;
alter table public.cv_adaptation drop column if exists applied_at;
alter table public.cv_adaptation drop column if exists verdicts;
alter table public.cv_adaptation drop column if exists battle;

-- Le type `cv_chat` sort de la contrainte ; les autres types permis restent (même lecture que la
-- 179 : les deux formes de Postgres, rien n'est réécrit si la contrainte est illisible).
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  if v_def is null or position('cv_chat' in v_def) = 0 then
    return;
  end if;
  select coalesce(array_agg(distinct k), '{}') into v_kinds
    from (
      select m[1] as k from regexp_matches(v_def, '''([a-z_]+)''', 'g') as m
      union
      select btrim(x) from regexp_matches(v_def, '\{([a-z_,]+)\}') as b,
                           unnest(string_to_array(b[1], ',')) as x
    ) found
   where k ~ '^[a-z_]+$' and k <> 'cv_chat';
  if cardinality(v_kinds) = 0 then
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  alter table public.llm_job drop constraint llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
end $$;

notify pgrst, 'reload schema';
