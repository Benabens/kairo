-- Test SQL de la migration 181 (cadence du serveur MCP HTTP). Base de RÉPÉTITION seulement
-- (scraper/tests/pg/embedded.sh, jamais la prod), tout dans une transaction annulée.
-- Lancé par mcp/src/transport/http/rate-limit-sql.test.mts quand KAIRO_TEST_DB_URL est défini :
--   psql "$KAIRO_TEST_DB_URL" -v ON_ERROR_STOP=1 -f mcp/sql/181_mcp_rate_limit.test.sql
-- Rôles et claims posés comme PostgREST (`set local role` + `request.jwt.claims`), un jeton
-- OAuth du serveur MCP portant `client_id`.

\set ON_ERROR_STOP 1
begin;

-- Rejouée sur une base où elle est déjà : idempotente.
\ir ../../supabase/migrations/181_mcp_rate_limit.sql

do $$
begin
  if (select max_hits from public.rate_limit_rule where scope = 'mcp_call') is distinct from 600
     or (select window_seconds from public.rate_limit_rule where scope = 'mcp_call') is distinct from 3600 then
    raise exception 'règle mcp_call absente ou différente';
  end if;
  if (select max_hits from public.rate_limit_rule where scope = 'mcp_write') is distinct from 60 then
    raise exception 'règle mcp_write absente ou différente';
  end if;
end
$$;

-- Deux comptes, créés par le verrou d'inscription ouvert (comme tests/pgtenancy.make_user).
reset role;
select set_config('request.jwt.claims', '', true);
update public.kairo_config set signup_open = true where true;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000180a1', 'mcp-a@example.com'),
  ('00000000-0000-4000-8000-0000000180b1', 'mcp-b@example.com');

-- Compte A : 60 écritures passent, la 61e est refusée avec un délai.
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000180a1","client_id":"client-test"}', true);
set local role authenticated;
do $$
declare
  r record;
begin
  for i in 1..60 loop
    select * into r from public.rate_limit_hit('mcp_write');
    if not r.allowed then raise exception 'mcp_write refusé au % e appel', i; end if;
  end loop;
  select * into r from public.rate_limit_hit('mcp_write');
  if r.allowed or r.retry_after_seconds < 1 or r.remaining <> 0 then
    raise exception '61e mcp_write accepté (ou sans délai)';
  end if;
  -- mcp_call a son propre compteur.
  select * into r from public.rate_limit_hit('mcp_call');
  if not r.allowed or r.remaining <> 599 then raise exception 'mcp_call mêlé à mcp_write'; end if;
end
$$;

-- Aucune lecture ni réglage direct par un compte.
do $$
begin
  begin
    perform 1 from public.rate_limit_counter;
    raise exception 'lecture directe du compteur permise';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.rate_limit_rule set max_hits = 100000 where scope = 'mcp_call';
    raise exception 'plafond modifiable par un compte';
  exception when insufficient_privilege then null;
  end;
end
$$;

-- Compte B : compteur à lui, intact.
reset role;
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000180b1","client_id":"client-test"}', true);
set local role authenticated;
do $$
declare
  r record;
begin
  select * into r from public.rate_limit_hit('mcp_write');
  if not r.allowed or r.remaining <> 59 then raise exception 'compteur partagé entre comptes'; end if;
end
$$;

-- Sans compte (anon) : refusé.
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
begin
  begin
    perform public.rate_limit_hit('mcp_call');
    raise exception 'anon accepté';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
rollback;
\echo 'OK 181_mcp_rate_limit'
