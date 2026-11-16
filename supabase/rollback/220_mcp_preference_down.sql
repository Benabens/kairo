-- Retour arrière de 220_mcp_preference.sql. Le serveur MCP lit alors une erreur et garde la
-- confirmation de chaque écriture (comportement d'avant la 220).
drop table if exists public.mcp_preference;
drop function if exists public.mcp_preference_guard();
