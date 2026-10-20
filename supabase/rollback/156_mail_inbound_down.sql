-- Retour arrière de la 156 (adresse de suivi). Les adresses des comptes sont perdues (une
-- nouvelle sera donnée si la 156 revient), les messages en file aussi. Les jobs `mail_classify`
-- sont annulés puis effacés, et le type retiré de la contrainte (les autres types sont gardés).
drop function if exists public.mail_inbound_purge(integer);
drop function if exists public.mail_inbound_done(uuid, text[]);
drop function if exists public.mail_inbound_pending(uuid, integer);
drop function if exists public.mail_inbound_accept(text, text[], text, timestamptz, text, text);
drop function if exists public.mail_inbound_rotate();
drop function if exists public.mail_inbound_address();
drop table if exists public.mail_inbound_queue;
drop table if exists public.mail_inbound_secret;
drop table if exists public.mail_inbound;
delete from public.llm_job where kind = 'mail_classify';

do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  -- Les deux formes que Postgres peut rendre : ARRAY['a'::text, …] ou '{a,b}'::text[].
  select coalesce(array_agg(distinct k), '{}') into v_kinds
  from (
    select m[1] as k from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m
    union
    select btrim(x) from regexp_matches(coalesce(v_def, ''), '\{([a-z_,]+)\}') as b,
                         unnest(string_to_array(b[1], ',')) as x
  ) found
  where k ~ '^[a-z_]+$';
  if v_def is not null and cardinality(v_kinds) = 0 then
    -- Une forme que l'on ne sait pas relire : on s'arrête plutôt que d'effacer les types admis.
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  v_kinds := array(select k from unnest(v_kinds) k where k <> 'mail_classify' order by k);
  alter table public.llm_job drop constraint if exists llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                 (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
end $$;

notify pgrst, 'reload schema';
