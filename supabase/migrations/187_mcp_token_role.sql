-- 187 — Jeton OAuth d'un client MCP : inutilisable hors du serveur MCP (S3, mcp/docs/s3.md).
--
-- Problème : un jeton d'accès émis par le serveur OAuth de Supabase pour un client MCP (Claude,
-- n'importe quel client enregistré par DCR) est un JWT `role: authenticated`. Avec la clé anon
-- (publique), ce client pouvait appeler PostgREST, Storage ou Realtime DIRECTEMENT, hors du MCP :
-- sans élicitation, sans quota, sur tout ce que la RLS du compte ouvre (profil de candidature,
-- dossiers, documents).
--
-- Ce que pose cette migration (ADDITIVE, idempotente) :
--  1. un rôle Postgres `kairo_mcp` SANS AUCUN DROIT (NOLOGIN, NOINHERIT, membre d'aucun rôle),
--     que PostgREST peut prendre (`grant kairo_mcp to authenticator`) ;
--  2. `public.kairo_mcp_access_token_hook(event)` — *Custom Access Token Hook* de Supabase Auth :
--     tout jeton émis pour un client OAuth (`client_id` présent) reçoit `role = kairo_mcp`.
--     Les autres jetons (l'app, l'extension, le MCP stdio de Ben) ne sont PAS touchés ;
--  3. `kairo_private.mcp_proof` : l'empreinte SHA-256 du secret du serveur MCP
--     (`KAIRO_MCP_DB_PROOF`, service Railway `kairo-mcp`). Table VIDE ici : Cowork y insère
--     l'empreinte (mcp/docs/mise-en-service.md) ; tant qu'elle est vide, aucun jeton OAuth ne lit rien ;
--  4. `public.kairo_pre_request()` — fonction *pre-request* de PostgREST, appelée avant CHAQUE
--     requête de l'API : rôle `kairo_mcp` + en-tête `x-kairo-mcp-proof` dont l'empreinte est connue
--     → `set role authenticated` pour la transaction (RLS du compte, paywall compris) ; sinon la
--     requête est refusée (42501). En défense en profondeur, un jeton `authenticated` qui porte un
--     `client_id` (hook pas encore branché) est refusé de la même façon sans la preuve.
--     Hors de PostgREST (Storage, Realtime), `kairo_mcp` n'a aucun droit : refus par défaut.
--
-- Effet sur l'app : aucun. Pour un jeton anon / authenticated sans `client_id`, la fonction
-- pre-request rend la main tout de suite (deux comparaisons).
--
-- ORDRE (mcp/docs/mise-en-service.md) : cette migration AVANT d'activer le hook dans
-- Supabase › Authentication › Hooks (un hook qui pointe vers une fonction absente bloque TOUTES
-- les connexions), et avant d'activer le serveur OAuth.
--
-- Retour arrière (dans cet ordre) :
--   1. Supabase › Authentication › Hooks : désactiver « Customize Access Token (JWT) Claims » ;
--   2. alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
--   3. drop function if exists public.kairo_pre_request();
--      drop function if exists public.kairo_mcp_access_token_hook(jsonb);
--      drop schema if exists kairo_private cascade;
--      revoke kairo_mcp from authenticator; drop role if exists kairo_mcp;
--   (`supabase/rollback/187_mcp_token_role_down.sql`.)

-- 1. Rôle restreint ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'kairo_mcp') then
    create role kairo_mcp nologin noinherit nobypassrls;
  end if;
end $$;
alter role kairo_mcp nologin noinherit nobypassrls;
-- kairo_mcp n'est membre d'AUCUN rôle : aucun droit de table, aucune politique RLS
-- « to authenticated » ne s'applique à lui. Le `set role authenticated` du pre-request est
-- vérifié par Postgres contre le rôle de SESSION (`authenticator`, déjà membre d'authenticated),
-- pas contre kairo_mcp : aucune appartenance à ajouter.

-- PostgREST (v12+) applique les réglages du rôle DU JETON (`kairo_mcp`), pas ceux d'`authenticated`
-- que le pre-request pose ensuite : sans ceci, une requête MCP n'aurait pas le `statement_timeout`
-- d'`authenticated` (Supabase : 8 s). On le recopie s'il existe (répétition du 27/10).
do $$
declare
  v text;
begin
  select split_part(c, '=', 2) into v
  from pg_db_role_setting s
  join pg_roles r on r.oid = s.setrole and r.rolname = 'authenticated'
  cross join lateral unnest(s.setconfig) c
  where s.setdatabase = 0 and c like 'statement_timeout=%'
  limit 1;
  if v is not null then
    execute format('alter role kairo_mcp set statement_timeout = %L', v);
  end if;
end $$;

-- Résoudre `public.kairo_pre_request()` sous ce rôle (USAGE seul : aucune table n'est accordée
-- à kairo_mcp ; une RPC passe d'abord par le pre-request, qui refuse sans la preuve).
grant usage on schema public to kairo_mcp;

-- PostgREST (rôle `authenticator`) doit pouvoir prendre le rôle du jeton. En prod le rôle existe
-- toujours ; sur un Postgres local sans lui, rien à faire.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'grant kairo_mcp to authenticator';
  end if;
end $$;

-- 2. Hook « Custom Access Token » --------------------------------------------------------------
-- Entrée (doc Supabase, 26/10/2026) : { user_id, claims, authentication_method, client_id? } ; le
-- `client_id` d'un client OAuth est dans `claims` et/ou à la racine selon la version de l'Auth :
-- les deux sont lus. Sortie : l'événement, `claims` remplacé.
-- Pur (aucune lecture de table), aucune exception possible sur un jeton de l'app : un hook en
-- erreur bloquerait toutes les connexions.
create or replace function public.kairo_mcp_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  client text := nullif(btrim(coalesce(event ->> 'client_id', claims ->> 'client_id', '')), '');
begin
  if client is null then
    -- Flux du serveur OAuth sans client identifiable : on n'émet pas un jeton complet.
    if event ->> 'authentication_method' = 'oauth_provider/authorization_code' then
      return jsonb_build_object('error', jsonb_build_object(
        'http_code', 403,
        'message', 'Client OAuth non identifié : jeton refusé.'));
    end if;
    return event;  -- jeton de l'app : inchangé
  end if;
  claims := jsonb_set(claims, '{role}', to_jsonb('kairo_mcp'::text));
  claims := jsonb_set(claims, '{client_id}', to_jsonb(client));
  return jsonb_set(event, '{claims}', claims);
end;
$$;

revoke execute on function public.kairo_mcp_access_token_hook(jsonb) from public;
revoke execute on function public.kairo_mcp_access_token_hook(jsonb) from anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    -- USAGE sur `public` aussi, comme le pose la doc Supabase des hooks : sans lui, le hook échoue
    -- et un hook en échec bloque TOUTES les connexions (prelaunch du 27/10, O2).
    execute 'grant usage on schema public to supabase_auth_admin';
    execute 'grant execute on function public.kairo_mcp_access_token_hook(jsonb) to supabase_auth_admin';
  end if;
end $$;
comment on function public.kairo_mcp_access_token_hook(jsonb) is
  'Hook Supabase Auth (Customize Access Token) : jeton d''un client OAuth (client_id) → role kairo_mcp, sans aucun droit hors du serveur MCP. 187, mcp/docs/s3.md.';

-- 3. Preuve du serveur MCP (schéma non exposé par l'API) ----------------------------------------
create schema if not exists kairo_private;
revoke all on schema kairo_private from public;
revoke all on schema kairo_private from anon, authenticated;

create table if not exists kairo_private.mcp_proof (
  sha256     bytea primary key check (octet_length(sha256) = 32),
  note       text not null default '',
  created_at timestamptz not null default now()
);
alter table kairo_private.mcp_proof enable row level security;  -- aucune politique : personne
revoke all on table kairo_private.mcp_proof from public;
revoke all on table kairo_private.mcp_proof from anon, authenticated, kairo_mcp;
comment on table kairo_private.mcp_proof is
  'Empreintes SHA-256 du secret KAIRO_MCP_DB_PROOF du service kairo-mcp (jamais le secret). Deux lignes pendant une rotation. 187.';

-- Vrai si la requête PostgREST en cours porte `x-kairo-mcp-proof` et que son empreinte est connue.
-- SECURITY DEFINER : seule porte vers la table ; ne rend qu'un booléen ; jamais d'exception.
create or replace function kairo_private.mcp_proof_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  proof text;
begin
  begin
    proof := nullif(current_setting('request.headers', true), '')::json ->> 'x-kairo-mcp-proof';
  exception when others then
    return false;
  end;
  if proof is null or length(proof) < 32 or length(proof) > 256 then
    return false;
  end if;
  return exists (
    select 1 from kairo_private.mcp_proof p
    where p.sha256 = pg_catalog.sha256(pg_catalog.convert_to(proof, 'UTF8'))
  );
end;
$$;
revoke execute on function kairo_private.mcp_proof_ok() from public;
grant usage on schema kairo_private to authenticated, kairo_mcp;
grant execute on function kairo_private.mcp_proof_ok() to authenticated, kairo_mcp;

-- 4. Gardien PostgREST (pre-request) ------------------------------------------------------------
-- SECURITY INVOKER obligatoire : `set role` est interdit dans une fonction SECURITY DEFINER.
-- `current_user` = rôle du jeton (PostgREST l'a posé juste avant).
-- Volontairement SANS clause `set search_path` (tous les noms sont qualifiés) : une clause SET
-- ouvre un niveau de GUC propre à la fonction, et le `set role` de la transaction ne doit pas
-- dépendre de la façon dont Postgres le referme.
create or replace function public.kairo_pre_request()
returns void
language plpgsql
as $$
declare
  who text := current_user;
begin
  if who = 'kairo_mcp' then
    if kairo_private.mcp_proof_ok() then
      -- Pour cette transaction seulement : la requête lit et écrit sous la RLS du compte
      -- (`auth.uid()` = `sub` du jeton, inchangé), politique RESTRICTIVE `paywall` comprise.
      perform pg_catalog.set_config('role', 'authenticated', true);
      return;
    end if;
    raise exception using
      errcode = '42501',
      message = 'Jeton réservé au serveur MCP de Kairo.',
      hint = 'Ce jeton OAuth ne sert que par https://mcp.kairocareer.app/mcp.';
  end if;
  -- IF IMBRIQUÉS, jamais un seul IF à AND : PL/pgSQL analyse une expression d'un bloc, et le nom
  -- qualifié `kairo_private.mcp_proof_ok` exige USAGE sur `kairo_private`, que ni `anon` ni
  -- `service_role` n'ont. Écrit en un seul IF, CHAQUE requête anon et service_role (scraper,
  -- workers, crons) était refusée en 42501 sur une connexion neuve (répétition du 27/10,
  -- mcp/docs/repetition-2026-10-27.md § 3). Ici, seul un jeton `authenticated` À `client_id`
  -- atteint la ligne qui nomme `kairo_private`.
  if who = 'authenticated' then
    if nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', ''), '') is not null then
      if not kairo_private.mcp_proof_ok() then
        -- Jeton OAuth resté `authenticated` (hook pas branché, ou renouvellement qu'il n'a pas vu).
        raise exception using
          errcode = '42501',
          message = 'Jeton réservé au serveur MCP de Kairo.',
          hint = 'Ce jeton OAuth ne sert que par https://mcp.kairocareer.app/mcp.';
      end if;
    end if;
  end if;
end;
$$;
grant execute on function public.kairo_pre_request() to anon, authenticated, kairo_mcp;
-- service_role passe aussi par PostgREST (scraper, workers) : le droit est dit, pas hérité des
-- droits par défaut de Supabase.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.kairo_pre_request() to service_role';
  end if;
end $$;
comment on function public.kairo_pre_request() is
  'PostgREST db-pre-request : rôle kairo_mcp → authenticated seulement avec la preuve du serveur MCP (x-kairo-mcp-proof), sinon refus. 187, mcp/docs/s3.md.';

-- Branché sur PostgREST (configuration en base du rôle `authenticator`, relue à chaud).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request to ''public.kairo_pre_request''';
    perform pg_notify('pgrst', 'reload config');
  end if;
end $$;
