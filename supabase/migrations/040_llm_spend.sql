-- 040_llm_spend.sql — lancement public, chantier 2 (IA pour tous). ADDITIVE.
--
-- Somme de la dépense API facturée (`llm_usage.cost_usd`) faite EN BASE : PostgREST ne rend
-- jamais plus de 1 000 lignes, une somme côté client deviendrait fausse dès qu'il y a du
-- monde. Sert au plafond global (`KAIRO_SPEND_CAP_USD`, p_user = null : tous les comptes) et
-- au plafond mensuel d'un compte (p_user). Appelée par le worker `sdk` seulement
-- (service_role) : aucun compte connecté ne peut lire la dépense des autres.
--
-- Le code (scraper/scoring/routing.py : spend_usd) fonctionne aussi SANS cette migration
-- (repli paginé) : l'ordre d'application par rapport au déploiement est libre.

create or replace function public.llm_spend_usd(p_since timestamptz, p_user uuid default null)
returns numeric
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(cost_usd), 0)
  from public.llm_usage
  where created_at >= p_since
    and (p_user is null or user_id = p_user);
$$;

revoke all on function public.llm_spend_usd(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.llm_spend_usd(timestamptz, uuid) to service_role;

-- Somme globale du mois : l'index existant est (user_id, created_at).
create index if not exists llm_usage_created_idx on public.llm_usage (created_at);
