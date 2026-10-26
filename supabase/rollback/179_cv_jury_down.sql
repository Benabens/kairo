-- Retour arrière de la migration 179 (« Mon CV » adapté à une offre). Rejouable.
--
-- PERTE : les Adaptations de chaque compte (CV de base copié, objections du Jury, décisions,
-- corrections, en-têtes du PDF), les jobs `cv_jury` de la file, et les PDF adaptés du stockage
-- `cv-adapted`. Le CV de base (cv_line, 165) n'est pas
-- touché. À n'exécuter qu'après le retour arrière du code qui lit ces tables (app, worker).
-- Supabase refuse d'effacer storage.objects en SQL : vider le bucket par le tableau de bord
-- (ou l'API Storage) d'abord ; sinon le bucket reste, sans politique, inaccessible aux comptes.

delete from public.llm_job where kind = 'cv_jury';

drop function if exists public.cv_jury_request_more(uuid, text);
drop function if exists public.cv_jury_request(uuid);
drop function if exists public.cv_jury_enqueue(uuid);
delete from public.rate_limit_rule where scope in ('cv_jury', 'cv_pdf');

drop policy if exists cv_adapted_self_select on storage.objects;
drop policy if exists cv_adapted_self_insert on storage.objects;
drop policy if exists cv_adapted_self_update on storage.objects;
drop policy if exists cv_adapted_self_delete on storage.objects;
delete from storage.buckets b
 where b.id = 'cv-adapted'
   and not exists (select 1 from storage.objects o where o.bucket_id = b.id);

drop table if exists public.cv_adaptation;

-- Le type `cv_jury` sort de la contrainte ; les autres types permis restent (même lecture que
-- la 179 : les deux formes de Postgres, rien n'est réécrit si la contrainte est illisible).
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  if v_def is null or position('cv_jury' in v_def) = 0 then
    return;
  end if;
  select coalesce(array_agg(distinct k), '{}') into v_kinds
    from (
      select m[1] as k from regexp_matches(v_def, '''([a-z_]+)''', 'g') as m
      union
      select btrim(x) from regexp_matches(v_def, '\{([a-z_,]+)\}') as b,
                           unnest(string_to_array(b[1], ',')) as x
    ) found
   where k ~ '^[a-z_]+$' and k <> 'cv_jury';
  if cardinality(v_kinds) = 0 then
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  alter table public.llm_job drop constraint llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
end $$;

notify pgrst, 'reload schema';
