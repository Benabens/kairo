-- Retour arrière de la 201 (annulations du MCP). Les jetons déjà rendus ne s'annulent plus :
-- le serveur MCP tolère l'absence de la table (`annulation: null`, `annuler` = rien à annuler).
drop table if exists public.mcp_undo cascade;
drop function if exists public.mcp_undo_guard();
