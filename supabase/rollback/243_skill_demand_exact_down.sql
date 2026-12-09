-- Retour arrière de 243 : la lecture de 242 (dictionnaire + clé ou libellé exacts, ensemble).
create or replace function public.job_skill_keys(p_name text) returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array(
    select k from unnest(public.job_skills_in(p_name)) k
    union
    select s.key from public.job_skill s
    where s.key = lower(btrim(coalesce(p_name, ''))) or lower(s.label) = lower(btrim(coalesce(p_name, '')))
    order by 1
  ), '{}')
$$;
revoke all on function public.job_skill_keys(text) from public, anon, authenticated;
