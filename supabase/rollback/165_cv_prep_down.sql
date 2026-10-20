-- Retour arrière de la migration 165 (« Mon CV »). Rejouable.
--
-- PERTE : le découpage du CV de chaque compte, ses fiches (notes, histoires, chiffres,
-- liens, questions, réponses), les propositions du modèle, les préparations d'entretien,
-- les réponses préparées et les jobs `cv_sheet` de la file. Le CV déposé (le PDF) n'est pas
-- touché : la page « Mon CV » pourra le relire.
-- À n'exécuter qu'après le retour arrière du code qui lit ces tables (l'app) et de celui qui
-- traite ce type (le worker).

delete from public.llm_job where kind = 'cv_sheet';

drop function if exists public.cv_sheet_request(uuid[]);
drop function if exists public.cv_split_save(jsonb, uuid[], uuid[]);
delete from public.rate_limit_rule where scope = 'cv_sheet';

drop table if exists public.cv_interview;
drop table if exists public.cv_answer;
drop table if exists public.cv_line;
drop function if exists public.cv_line_cap();
drop function if exists public.cv_answer_cap();
drop function if exists public.cv_touch();

-- Le type `cv_sheet` sort de la contrainte ; les autres types permis restent.
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conname = 'llm_job_kind_check' and conrelid = 'public.llm_job'::regclass;
  if v_def is null or position('''cv_sheet''' in v_def) = 0 then
    return;
  end if;
  select array_agg(m[1] order by m[1]) into v_kinds
    from regexp_matches(v_def, '''([a-z_]+)''', 'g') as m
   where m[1] <> 'cv_sheet';
  alter table public.llm_job drop constraint llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ',') from unnest(v_kinds) as k));
end $$;

notify pgrst, 'reload schema';
