-- Test SQL de la migration 201 (`mcp_undo`) — base de RÉPÉTITION seulement, jamais la prod.
--
--   KAIRO_PG_PORT=54339 KAIRO_PG_DIR=/tmp/kairo-pg-mcpB scraper/tests/pg/embedded.sh up
--   psql -v ON_ERROR_STOP=1 postgresql://postgres@127.0.0.1:54339/postgres -f mcp/sql/201_mcp_undo.test.sql
--
-- Tout se joue dans une transaction annulée à la fin. Rôles et claims comme les pose PostgREST
-- (`set local role authenticated` + `request.jwt.claims`). Chaque échec lève une exception.

begin;

update public.kairo_config set signup_open = true;
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000201', 'alice-201@example.org'),
  ('bbbbbbbb-0000-4000-8000-000000000201', 'bob-201@example.org');

-- ----------------------------------------------------------------- Alice enregistre une annulation
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000201"}', true);
set local role authenticated;

insert into public.mcp_undo (id, user_id, tool, units, created_at, expires_at, undone_at, outcome)
values ('eeeeeeee-0000-4000-8000-000000000201', 'bbbbbbbb-0000-4000-8000-000000000201', 'changer_etape',
        '[{"objet":"Acme — Intern","etat":"Candidaté","retour":"Repéré","ops":[]}]',
        now() - interval '1 day', now() + interval '90 days', now(), '{"x":1}');

do $$
declare r public.mcp_undo;
begin
  select * into r from public.mcp_undo where id = 'eeeeeeee-0000-4000-8000-000000000201';
  if r.user_id <> 'aaaaaaaa-0000-4000-8000-000000000201' then raise exception 'ÉCHEC : le compte n''est pas posé par la base'; end if;
  if r.undone_at is not null or r.outcome is not null then raise exception 'ÉCHEC : clôture posée à l''insertion'; end if;
  if r.expires_at > now() + interval '7 days' then raise exception 'ÉCHEC : échéance non bornée à 7 jours'; end if;
  if r.created_at < now() - interval '1 minute' then raise exception 'ÉCHEC : date de création réécrite'; end if;
end $$;

-- Liste vide, trop longue, ou pas une liste : refusée.
do $$
begin
  insert into public.mcp_undo (tool, units) values ('changer_etape', '[]');
  raise exception 'ÉCHEC : liste vide acceptée';
exception when check_violation then null;
end $$;
do $$
begin
  insert into public.mcp_undo (tool, units)
  select 'changer_etape', jsonb_agg(jsonb_build_object('objet', i)) from generate_series(1, 26) i;
  raise exception 'ÉCHEC : 26 unités acceptées';
exception when check_violation then null;
end $$;
do $$
begin
  insert into public.mcp_undo (tool, units) values ('Changer étape', '[{}]');
  raise exception 'ÉCHEC : nom d''outil libre accepté';
exception when check_violation then null;
end $$;

-- Contenu immuable : ni les unités, ni l'outil, ni l'échéance.
do $$
begin
  update public.mcp_undo set units = '[{"objet":"autre"}]' where id = 'eeeeeeee-0000-4000-8000-000000000201';
  raise exception 'ÉCHEC : unités réécrites';
exception when sqlstate 'P0001' then null;
end $$;
do $$
begin
  update public.mcp_undo set expires_at = now() + interval '30 days' where id = 'eeeeeeee-0000-4000-8000-000000000201';
  raise exception 'ÉCHEC : échéance prolongée';
exception when sqlstate 'P0001' then null;
end $$;

-- Clôture : une fois, et `undone_at` = l'heure de la base.
update public.mcp_undo set undone_at = '2000-01-01', outcome = '{"statut":"annulee"}'
 where id = 'eeeeeeee-0000-4000-8000-000000000201';
do $$
declare r public.mcp_undo;
begin
  select * into r from public.mcp_undo where id = 'eeeeeeee-0000-4000-8000-000000000201';
  if r.undone_at < now() - interval '1 minute' then raise exception 'ÉCHEC : undone_at choisi par le client'; end if;
  if r.outcome->>'statut' <> 'annulee' then raise exception 'ÉCHEC : issue non enregistrée'; end if;
end $$;
do $$
begin
  update public.mcp_undo set undone_at = now(), outcome = '{"statut":"bis"}' where id = 'eeeeeeee-0000-4000-8000-000000000201';
  raise exception 'ÉCHEC : annulée deux fois';
exception when sqlstate 'P0001' then null;
end $$;

-- Une seconde annulation, pour le test de Bob.
insert into public.mcp_undo (id, tool, units)
values ('ffffffff-0000-4000-8000-000000000201', 'ajouter_offre', '[{"objet":"Acme — Intern","ops":[]}]');

-- ----------------------------------------------------------------- Bob ne voit ni ne touche rien
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"bbbbbbbb-0000-4000-8000-000000000201"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.mcp_undo;
  if n <> 0 then raise exception 'ÉCHEC : Bob voit % annulation(s) d''Alice', n; end if;
  update public.mcp_undo set undone_at = now() where id = 'ffffffff-0000-4000-8000-000000000201';
  delete from public.mcp_undo where id = 'ffffffff-0000-4000-8000-000000000201';
end $$;

-- ----------------------------------------------------------------- Paywall : sans accès, rien
reset role;
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'mcp_undo'
                and policyname = 'paywall' and permissive = 'RESTRICTIVE') is not true then
    raise exception 'ÉCHEC : politique RESTRICTIVE paywall absente';
  end if;
  if (select undone_at from public.mcp_undo where id = 'ffffffff-0000-4000-8000-000000000201') is not null then
    raise exception 'ÉCHEC : Bob a clos l''annulation d''Alice';
  end if;
  if not exists (select 1 from public.mcp_undo where id = 'ffffffff-0000-4000-8000-000000000201') then
    raise exception 'ÉCHEC : Bob a effacé l''annulation d''Alice';
  end if;
end $$;

-- anon : aucun droit.
do $$
begin
  if has_table_privilege('anon', 'public.mcp_undo', 'select') then raise exception 'ÉCHEC : anon lit mcp_undo'; end if;
end $$;

-- Paywall (140) : Alice sans abonnement ne lit ni n'écrit plus rien.
update public.kairo_config set paywall = true;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"aaaaaaaa-0000-4000-8000-000000000201"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.mcp_undo;
  if n <> 0 then raise exception 'ÉCHEC : paywall — l''annulation se lit sans abonnement'; end if;
  begin
    insert into public.mcp_undo (tool, units) values ('changer_etape', '[{"objet":"x","ops":[]}]');
    raise exception 'ÉCHEC : paywall — annulation enregistrée sans abonnement';
  exception when insufficient_privilege then null;
  end;
end $$;

select 'OK 201_mcp_undo' as resultat;
rollback;
