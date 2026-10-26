-- 181 — Cadence du serveur MCP HTTP (Kairo MCP v2, module A ; mcp/docs/http.md § Quota).
--
-- Deux actions de plus pour le compteur de la 071 (`rate_limit_hit`), appelées par le service
-- `kairo-mcp` AVEC LE JETON DU COMPTE (jamais service_role) avant chaque appel payant :
--   mcp_call  : tout appel d'outil, lecture de ressource, prompt   — 600 par heure
--   mcp_write : en plus, un outil qui écrit (module B)              —  60 par heure
-- Le service garde aussi un seau en mémoire (120 en rafale, 2 par seconde) : la base borne
-- l'heure et tient entre instances, le seau borne la rafale. Tant que cette migration n'est pas
-- appliquée, `rate_limit_hit` répond « action inconnue » (22023) et le service s'en tient au seau
-- (journal `rate_limit.scope_absent`) : AUCUN ordre imposé entre cette migration et le déploiement.
--
-- Changer un plafond = un `update public.rate_limit_rule … where scope = 'mcp_call'` (Cowork),
-- sans redéploiement. ADDITIVE : deux lignes, rien d'autre ; idempotente.
-- Retour arrière : delete from public.rate_limit_rule where scope in ('mcp_call', 'mcp_write');
--   (les compteurs suivent par la clé étrangère `on delete cascade`).

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('mcp_call',  600, 3600, 'Serveur MCP (HTTP) : appel d''outil, lecture de ressource ou prompt'),
  ('mcp_write',  60, 3600, 'Serveur MCP (HTTP) : outil qui écrit dans le compte')
on conflict (scope) do nothing;
