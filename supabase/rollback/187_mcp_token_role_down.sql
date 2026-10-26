-- Retour arrière de la 187 (S3, mcp/docs/s3.md). AVANT de le lancer : Supabase › Authentication ›
-- Hooks › « Customize Access Token (JWT) Claims » DÉSACTIVÉ (un hook qui pointe vers une fonction
-- absente bloque toutes les connexions). Après : le serveur MCP HTTP refuse tous les jetons OAuth
-- (rôle kairo_mcp exigé) — couper aussi le serveur OAuth ou le service kairo-mcp.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator reset pgrst.db_pre_request';
    perform pg_notify('pgrst', 'reload config');
  end if;
end $$;

drop function if exists public.kairo_pre_request();
drop function if exists public.kairo_mcp_access_token_hook(jsonb);
drop schema if exists kairo_private cascade;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'kairo_mcp') then
    if exists (select 1 from pg_roles where rolname = 'authenticator') then
      execute 'revoke kairo_mcp from authenticator';
    end if;
    execute 'revoke usage on schema public from kairo_mcp';
    execute 'drop role kairo_mcp';
  end if;
end $$;
