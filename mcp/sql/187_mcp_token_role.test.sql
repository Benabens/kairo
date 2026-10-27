-- Test SQL de la migration 187 (S3 : jeton OAuth MCP inutilisable hors du serveur MCP).
-- Base de RÉPÉTITION seulement (scraper/tests/pg/embedded.sh, jamais la prod), tout dans une
-- transaction annulée. Lancé par mcp/src/auth/http/token-role-sql.test.mts quand
-- KAIRO_TEST_DB_URL est défini :
--   psql "$KAIRO_TEST_DB_URL" -v ON_ERROR_STOP=1 -f mcp/sql/187_mcp_token_role.test.sql
-- Les requêtes PostgREST sont rejouées comme PostgREST les fait : `set local role <rôle du jeton>`,
-- `request.jwt.claims`, `request.headers`, puis `select public.kairo_pre_request()`, puis la requête.

\set ON_ERROR_STOP 1
begin;

-- Les rôles de Supabase que le stub local n'a pas : la migration doit s'y brancher.
-- `authenticator` comme chez Supabase : NOINHERIT, peut devenir anon / authenticated.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator nologin noinherit;
  end if;
  grant anon, authenticated, service_role to authenticator;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin nologin;
  end if;
end $$;

-- Comme chez Supabase : `authenticated` a un statement_timeout que kairo_mcp doit reprendre.
alter role authenticated set statement_timeout = '8s';

-- Rejouée sur une base où elle est déjà : idempotente (et branche authenticator / auth admin).
\ir ../../supabase/migrations/187_mcp_token_role.sql
\ir ../../supabase/migrations/187_mcp_token_role.sql

-- 1. Rôle, droits, branchement --------------------------------------------------------------------
do $$
declare
  r record;
begin
  select rolcanlogin, rolinherit, rolbypassrls into r from pg_roles where rolname = 'kairo_mcp';
  if r is null or r.rolcanlogin or r.rolinherit or r.rolbypassrls then
    raise exception 'kairo_mcp : doit être NOLOGIN NOINHERIT NOBYPASSRLS';
  end if;
  if exists (select 1 from pg_auth_members m join pg_roles ro on ro.oid = m.member where ro.rolname = 'kairo_mcp') then
    raise exception 'kairo_mcp ne doit être membre d''aucun rôle';
  end if;
  if not pg_has_role('authenticator', 'kairo_mcp', 'MEMBER') then
    raise exception 'authenticator ne peut pas prendre le rôle kairo_mcp';
  end if;
  if not exists (
    select 1 from pg_db_role_setting s join pg_roles ro on ro.oid = s.setrole
    where ro.rolname = 'authenticator' and 'pgrst.db_pre_request=public.kairo_pre_request' = any (s.setconfig)
  ) then
    raise exception 'pgrst.db_pre_request non posé sur authenticator';
  end if;
  if not has_function_privilege('supabase_auth_admin', 'public.kairo_mcp_access_token_hook(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.kairo_mcp_access_token_hook(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.kairo_mcp_access_token_hook(jsonb)', 'execute')
     or has_function_privilege('kairo_mcp', 'public.kairo_mcp_access_token_hook(jsonb)', 'execute') then
    raise exception 'hook : exécutable par supabase_auth_admin seul';
  end if;
  if not exists (
    select 1 from pg_db_role_setting s join pg_roles ro on ro.oid = s.setrole
    where ro.rolname = 'kairo_mcp' and 'statement_timeout=8s' = any (s.setconfig)
  ) then
    raise exception 'kairo_mcp : statement_timeout d''authenticated non recopié';
  end if;
  if not has_function_privilege('service_role', 'public.kairo_pre_request()', 'execute') then
    raise exception 'service_role ne peut pas exécuter le pre-request';
  end if;
  if has_function_privilege('anon', 'kairo_private.mcp_proof_ok()', 'execute') then
    raise exception 'mcp_proof_ok exécutable par anon';
  end if;
  if has_table_privilege('authenticated', 'kairo_private.mcp_proof', 'select')
     or has_table_privilege('kairo_mcp', 'kairo_private.mcp_proof', 'select')
     or has_table_privilege('anon', 'kairo_private.mcp_proof', 'select') then
    raise exception 'empreintes lisibles par un rôle de l''API';
  end if;
end $$;

-- 2. Hook « Custom Access Token » -----------------------------------------------------------------
do $$
declare
  app jsonb := '{"user_id":"00000000-0000-4000-8000-0000000187a1","authentication_method":"magiclink",
                 "claims":{"sub":"00000000-0000-4000-8000-0000000187a1","role":"authenticated","aud":"authenticated"}}';
  oauth_in_claims jsonb := '{"user_id":"00000000-0000-4000-8000-0000000187a1","authentication_method":"oauth_provider/authorization_code",
                 "claims":{"sub":"00000000-0000-4000-8000-0000000187a1","role":"authenticated","aud":"authenticated","client_id":"c-1"}}';
  oauth_at_root jsonb := '{"user_id":"00000000-0000-4000-8000-0000000187a1","authentication_method":"oauth_provider/authorization_code",
                 "client_id":"c-2","claims":{"sub":"00000000-0000-4000-8000-0000000187a1","role":"authenticated","aud":"authenticated"}}';
  refresh jsonb := '{"user_id":"00000000-0000-4000-8000-0000000187a1","authentication_method":"token_refresh",
                 "claims":{"sub":"00000000-0000-4000-8000-0000000187a1","role":"authenticated","aud":"authenticated","client_id":"c-3"}}';
  orphan jsonb := '{"user_id":"00000000-0000-4000-8000-0000000187a1","authentication_method":"oauth_provider/authorization_code",
                 "claims":{"sub":"00000000-0000-4000-8000-0000000187a1","role":"authenticated","aud":"authenticated","client_id":""}}';
  o jsonb;
begin
  if public.kairo_mcp_access_token_hook(app) is distinct from app then
    raise exception 'hook : un jeton de l''app a été modifié';
  end if;
  o := public.kairo_mcp_access_token_hook(oauth_in_claims);
  if o -> 'claims' ->> 'role' <> 'kairo_mcp' or o -> 'claims' ->> 'client_id' <> 'c-1'
     or o -> 'claims' ->> 'aud' <> 'authenticated' or o -> 'claims' ->> 'sub' <> '00000000-0000-4000-8000-0000000187a1' then
    raise exception 'hook : client_id dans claims → role kairo_mcp attendu, reste inchangé (%)', o;
  end if;
  o := public.kairo_mcp_access_token_hook(oauth_at_root);
  if o -> 'claims' ->> 'role' <> 'kairo_mcp' or o -> 'claims' ->> 'client_id' <> 'c-2' then
    raise exception 'hook : client_id à la racine → role kairo_mcp + client_id dans claims (%)', o;
  end if;
  o := public.kairo_mcp_access_token_hook(refresh);
  if o -> 'claims' ->> 'role' <> 'kairo_mcp' then
    raise exception 'hook : un renouvellement OAuth doit rester kairo_mcp';
  end if;
  o := public.kairo_mcp_access_token_hook(orphan);
  if (o -> 'error' ->> 'http_code')::int <> 403 or o ? 'claims' then
    raise exception 'hook : flux OAuth sans client identifiable → erreur attendue (%)', o;
  end if;
end $$;

-- 3. Données de répétition : deux comptes, une table sous RLS comme celles de Kairo ----------------
create table public.kairo_s3_probe (user_id uuid not null, v text not null);
alter table public.kairo_s3_probe enable row level security;
create policy s3_own on public.kairo_s3_probe for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert on public.kairo_s3_probe to authenticated;
insert into public.kairo_s3_probe values
  ('00000000-0000-4000-8000-0000000187a1', 'a'),
  ('00000000-0000-4000-8000-0000000187b1', 'b');
insert into kairo_private.mcp_proof (sha256, note)
values (sha256(convert_to('preuve-de-test-du-serveur-mcp-0123456789abcdef', 'UTF8')), 'test');

-- Désormais comme PostgREST : session `authenticator` (pas superutilisateur), qui prend le rôle
-- du jeton. `set role` est vérifié contre CE rôle de session.
set local session authorization authenticator;

-- 3 bis. Connexion PostgREST neuve dont la PREMIÈRE requête vient d'anon puis du scraper
-- (service_role) : l'expression du pre-request s'initialise sous CES rôles, qui n'ont ni USAGE sur
-- `kairo_private` ni EXECUTE sur `mcp_proof_ok`. Avant le correctif du 27/10 (un seul IF à AND),
-- les deux échouaient en 42501 — toutes les requêtes anon et service_role de la prod. Ce bloc
-- doit rester AVANT tout appel du pre-request par authenticated / kairo_mcp : dans une même
-- transaction, PL/pgSQL réutilise l'expression déjà initialisée et ne revérifie pas les droits.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('request.headers', '{}', true);
set local role anon;
select public.kairo_pre_request();
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public.kairo_pre_request();
do $$
begin
  if current_user <> 'service_role' then raise exception 'service_role : rôle changé (%)', current_user; end if;
end $$;
reset role;

-- 4. Jeton OAuth utilisé DIRECTEMENT (sans la preuve) : tout est refusé ----------------------------
select set_config('request.jwt.claims',
  '{"role":"kairo_mcp","sub":"00000000-0000-4000-8000-0000000187a1","client_id":"c-1"}', true);
select set_config('request.headers', '{"user-agent":"curl"}', true);
set local role kairo_mcp;
do $$
begin
  begin
    perform public.kairo_pre_request();
    raise exception 'pre-request : kairo_mcp sans preuve accepté';
  exception when insufficient_privilege then null;
  end;
  -- Hors PostgREST (Storage, Realtime : pas de pre-request) : aucun droit.
  begin
    perform 1 from public.kairo_s3_probe;
    raise exception 'kairo_mcp lit une table de compte sans passer par le pre-request';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from kairo_private.mcp_proof;
    raise exception 'kairo_mcp lit les empreintes';
  exception when insufficient_privilege then null;
  end;
  if kairo_private.mcp_proof_ok() then raise exception 'preuve acceptée sans en-tête'; end if;
  if current_user <> 'kairo_mcp' then raise exception 'rôle changé sans preuve'; end if;
end $$;

-- Mauvaise preuve, preuve trop courte : refusées.
select set_config('request.headers', '{"x-kairo-mcp-proof":"preuve-de-test-du-serveur-mcp-0123456789abcdeX"}', true);
do $$
begin
  begin
    perform public.kairo_pre_request();
    raise exception 'pre-request : mauvaise preuve acceptée';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.headers', '{"x-kairo-mcp-proof":"court"}', true);
do $$
begin
  if kairo_private.mcp_proof_ok() then raise exception 'preuve trop courte acceptée'; end if;
end $$;
select set_config('request.headers', 'pas du json', true);
do $$
begin
  if kairo_private.mcp_proof_ok() then raise exception 'en-têtes illisibles acceptés'; end if;
end $$;

-- 5. Le serveur MCP (jeton + preuve) : RLS du compte, rien de plus ---------------------------------
reset role;
select set_config('request.headers', '{"x-kairo-mcp-proof":"preuve-de-test-du-serveur-mcp-0123456789abcdef"}', true);
set local role kairo_mcp;
select public.kairo_pre_request();
do $$
begin
  if current_user <> 'authenticated' then raise exception 'pre-request : pas de passage à authenticated (%)', current_user; end if;
  if (select count(*) from public.kairo_s3_probe) <> 1
     or (select v from public.kairo_s3_probe) <> 'a' then
    raise exception 'RLS : le serveur MCP doit voir la seule ligne du compte A';
  end if;
  begin
    insert into public.kairo_s3_probe values ('00000000-0000-4000-8000-0000000187b1', 'x');
    raise exception 'RLS : écriture pour un autre compte acceptée';
  exception when insufficient_privilege then null;
  end;
  insert into public.kairo_s3_probe values ('00000000-0000-4000-8000-0000000187a1', 'a2');
  begin
    perform 1 from kairo_private.mcp_proof;
    raise exception 'empreintes lisibles après passage à authenticated';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 6. Jeton OAuth resté `authenticated` (hook pas branché) : refusé sans la preuve -------------------
reset role;
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000187a1","client_id":"c-1"}', true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$
begin
  begin
    perform public.kairo_pre_request();
    raise exception 'pre-request : jeton OAuth authenticated sans preuve accepté';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.headers', '{"x-kairo-mcp-proof":"preuve-de-test-du-serveur-mcp-0123456789abcdef"}', true);
select public.kairo_pre_request();

-- 7. L'app (jeton sans client_id), anon : le pre-request ne change rien -----------------------------
reset role;
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000187b1","aud":"authenticated"}', true);
select set_config('request.headers', '{}', true);
set local role authenticated;
select public.kairo_pre_request();
do $$
begin
  if current_user <> 'authenticated' then raise exception 'app : rôle changé'; end if;
  if (select count(*) from public.kairo_s3_probe) <> 1 or (select v from public.kairo_s3_probe) <> 'b' then
    raise exception 'app : RLS du compte B attendue';
  end if;
end $$;
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public.kairo_pre_request();
reset role;
-- Requêtes sans claims du tout (PostgREST sans jeton) : rien ne casse.
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
set local role anon;
select public.kairo_pre_request();
reset role;
do $$
begin
  if session_user <> 'authenticator' then raise exception 'banc : session % au lieu d''authenticator', session_user; end if;
end $$;

reset session authorization;
rollback;
\echo 'OK 187_mcp_token_role'
