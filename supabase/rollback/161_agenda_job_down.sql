-- Retour arrière de la 161 (bilan des Échéances en file). Les jobs `agenda_extract` sont
-- effacés (ils ne portent rien d'utile une fois lus), le type sort de la contrainte en gardant
-- les autres ; la page Échéances dit que la lecture d'un bilan n'est pas disponible.
delete from public.llm_job where kind = 'agenda_extract';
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
     and k ~ '^[a-z_]+$' and k <> 'agenda_extract';
  if v_kinds is null then
    raise exception '161 (retour) : llm_job_kind_check introuvable ou illisible — rien n''est changé';
  end if;
  alter table public.llm_job drop constraint llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind in (%s))',
                 (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
end $$;
drop function if exists public.agenda_job_purge(integer);
drop function if exists public.agenda_job_close(uuid);
drop function if exists public.agenda_job_enqueue(text);
delete from public.rate_limit_rule where scope = 'agenda_job';
notify pgrst, 'reload schema';
