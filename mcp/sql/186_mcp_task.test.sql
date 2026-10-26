-- Test SQL de la migration 186 (`mcp_task`) — base de RÉPÉTITION seulement, jamais la prod.
--
--   KAIRO_PG_PORT=54339 KAIRO_PG_DIR=/tmp/kairo-pg-mcpB scraper/tests/pg/embedded.sh up
--   psql -v ON_ERROR_STOP=1 postgresql://postgres@127.0.0.1:54339/postgres -f mcp/sql/186_mcp_task.test.sql
--
-- Tout se joue dans une transaction annulée à la fin. Rôles et claims comme les pose PostgREST
-- (`set local role authenticated` + `request.jwt.claims`). Chaque échec lève une exception.

begin;

-- Deux comptes (inscription par le verrou ouvert, comme scraper/tests/pgtenancy.py).
update public.kairo_config set signup_open = true;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000185', 'alice-185@example.org'),
  ('bbbbbbbb-0000-4000-8000-000000000185', 'bob-185@example.org');
insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source)
values ('cccccccc-0000-4000-8000-000000000185', 'mcp-185', 'internship', 'internship', 'Intern', 'Acme', 'custom:test');
insert into public.application (id, user_id, opportunity_id, status)
values ('dddddddd-0000-4000-8000-000000000185', 'aaaaaaaa-0000-4000-8000-000000000185', 'cccccccc-0000-4000-8000-000000000185', 'saved');

create temp table t185 (k text primary key, v uuid) on commit drop;
grant all on t185 to authenticated;

-- ----------------------------------------------------------------- Alice crée une tâche
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000185"}', true);
set local role authenticated;

insert into public.mcp_task (id, user_id, tool, args, state, job_table, job_id, input_key, input_request, input_expires_at)
values ('eeeeeeee-0000-4000-8000-000000000185', 'bbbbbbbb-0000-4000-8000-000000000185', 'preparer_candidature',
        '{"candidature_id":"dddddddd-0000-4000-8000-000000000185"}', 'started', 'apply_job',
        'ffffffff-0000-4000-8000-000000000185', 'confirmer', '{"method":"elicitation/create"}', now() + interval '30 days');

do $$
declare r public.mcp_task;
begin
  select * into r from public.mcp_task where id = 'eeeeeeee-0000-4000-8000-000000000185';
  if r.user_id <> 'aaaaaaaa-0000-4000-8000-000000000185' then raise exception 'ÉCHEC : le compte n''est pas posé par la base'; end if;
  if r.state <> 'input_required' or r.job_id is not null then raise exception 'ÉCHEC : état initial non imposé'; end if;
  if r.input_expires_at > now() + interval '24 hours' then raise exception 'ÉCHEC : échéance de la question non bornée'; end if;
end $$;

-- Arguments, outil : immuables.
do $$
begin
  update public.mcp_task set args = '{"candidature_id":"x"}' where id = 'eeeeeeee-0000-4000-8000-000000000185';
  raise exception 'ÉCHEC : args réécrits';
exception when sqlstate 'P0001' then null;
end $$;

-- Lancer avec un travail qui n'est pas le sien (inexistant pour elle) : refusé.
do $$
begin
  update public.mcp_task set state = 'started', job_table = 'apply_job', job_id = 'ffffffff-0000-4000-8000-000000000185'
   where id = 'eeeeeeee-0000-4000-8000-000000000185';
  raise exception 'ÉCHEC : travail d''un autre rattaché';
exception when sqlstate '42501' then null;
end $$;

-- Son vrai travail : accepté.
insert into public.apply_job (application_id, kind) values ('dddddddd-0000-4000-8000-000000000185', 'plan');
insert into t185 select 'job', id from public.apply_job where application_id = 'dddddddd-0000-4000-8000-000000000185';
update public.mcp_task set state = 'started', job_table = 'apply_job', job_id = (select v from t185 where k = 'job')
 where id = 'eeeeeeee-0000-4000-8000-000000000185';

do $$
begin
  if (select state from public.mcp_task where id = 'eeeeeeee-0000-4000-8000-000000000185') <> 'started' then
    raise exception 'ÉCHEC : transition input_required → started refusée';
  end if;
  -- Retour en arrière interdit.
  begin
    update public.mcp_task set state = 'input_required' where id = 'eeeeeeee-0000-4000-8000-000000000185';
    raise exception 'ÉCHEC : retour à input_required accepté';
  exception when sqlstate 'P0001' then null;
  end;
  -- Re-rattacher un autre travail : interdit.
  begin
    update public.mcp_task set job_id = gen_random_uuid() where id = 'eeeeeeee-0000-4000-8000-000000000185';
    raise exception 'ÉCHEC : travail re-rattaché';
  exception when sqlstate 'P0001' then null;
  end;
end $$;

update public.mcp_task set state = 'cancelled' where id = 'eeeeeeee-0000-4000-8000-000000000185';

-- ----------------------------------------------------------------- Bob ne voit rien d'Alice
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"bbbbbbbb-0000-4000-8000-000000000185"}', true);
do $$
declare n int;
begin
  select count(*) into n from public.mcp_task;
  if n <> 0 then raise exception 'ÉCHEC : Bob voit la tâche d''Alice'; end if;
  update public.mcp_task set status_message = 'x' where id = 'eeeeeeee-0000-4000-8000-000000000185';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : Bob modifie la tâche d''Alice'; end if;
  delete from public.mcp_task where id = 'eeeeeeee-0000-4000-8000-000000000185';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC : Bob efface la tâche d''Alice'; end if;
end $$;

-- ----------------------------------------------------------------- Visiteur : aucun droit
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  perform 1 from public.mcp_task;
  raise exception 'ÉCHEC : anon lit mcp_task';
exception when insufficient_privilege then null;
end $$;

-- ----------------------------------------------------------------- Paywall (140) : Alice sans abonnement
reset role;
update public.kairo_config set paywall = true;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000185"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.mcp_task;
  if n <> 0 then raise exception 'ÉCHEC : paywall — la tâche se lit sans abonnement'; end if;
  begin
    insert into public.mcp_task (tool) values ('preparer_candidature');
    raise exception 'ÉCHEC : paywall — tâche créée sans abonnement';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ----------------------------------------------------------------- Règle « chaque table d'un compte porte le verrou »
reset role;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'mcp_task'
                  and policyname = 'paywall' and permissive = 'RESTRICTIVE' and cmd = 'ALL'
                  and roles @> array['authenticated']::name[]) then
    raise exception 'ÉCHEC : mcp_task sans politique RESTRICTIVE paywall';
  end if;
end $$;

select 'OK 186_mcp_task' as resultat;
rollback;
