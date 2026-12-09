-- 243 — Compétences demandées : un nom exact du dictionnaire ne vise que sa compétence.
--
-- `job_skill_keys` (242) lit le nom d'une compétence (libellé d'une fiche cible, sujet de Mes
-- compétences) par le dictionnaire ET par sa clé ou son libellé exacts. Un libellé exact comme
-- « API de LLM (OpenAI, Anthropic…) » (llm-apis) y faisait aussi lire « api » : la fiche disait
-- « API / REST » utile, Kairo l'affichait indispensable (vu en prod le 09/12). Désormais : un nom
-- qui EST une clé ou un libellé du dictionnaire ne donne que cette compétence ; un autre nom reste
-- lu par le dictionnaire. Additive : la fonction seule change, ses appelants (skill_demand_held,
-- skill_demand) la relisent tels quels. Retour arrière : supabase/rollback/243_skill_demand_exact_down.sql.

create or replace function public.job_skill_keys(p_name text) returns text[]
language sql
stable
set search_path = ''
as $$
  with exact as (
    select s.key from public.job_skill s
    where s.key = lower(btrim(coalesce(p_name, ''))) or lower(s.label) = lower(btrim(coalesce(p_name, '')))
  )
  select coalesce(
    (select array_agg(e.key order by e.key) from exact e),
    public.job_skills_in(p_name)
  )
$$;
revoke all on function public.job_skill_keys(text) from public, anon, authenticated;
