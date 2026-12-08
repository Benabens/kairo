-- Retour arrière de 242_skill_demand.sql (Compétences demandées).
-- Retire les fonctions, le déclencheur sur `opportunity` et les deux tables. Rien d'un compte n'est
-- touché : `opportunity_skill` n'est qu'une lecture recalculable du catalogue, `job_skill` un
-- vocabulaire. L'app et le MCP déployés lisent « fonction absente » et masquent le bloc.

drop trigger if exists opportunity_skill_ins on public.opportunity;
drop trigger if exists opportunity_skill_upd on public.opportunity;
drop trigger if exists opportunity_skill_gone on public.opportunity;

drop function if exists public.skill_demand_offers(text, text, int);
drop function if exists public.skill_demand(text, uuid);
drop function if exists public.skill_demand_held();
drop function if exists public.skill_demand_role_shown(text);
drop function if exists public.skill_demand_role_offers(text);
drop function if exists public.opportunity_skill_refresh(int);
drop function if exists public.opportunity_skill_touch();
drop function if exists public.opportunity_skill_drop();
drop function if exists public.opportunity_skill_read(uuid, text, text);
drop table if exists kairo_private.opportunity_skill;
drop function if exists public.title_words(text);
drop function if exists public.job_skill_keys(text);
drop function if exists public.job_skills_in(text);
drop function if exists public.job_skill_vocab();
drop table if exists public.job_skill;

notify pgrst, 'reload schema';
