-- Retour de 217 : restaure le parcours catalogue + sondes opportunity_user de la 211/212.
do $rollback$
declare
  definition text;
  added_ctes constant text := E'),\n-- 217 : notes du compte et catalogue vivant lus chacun une fois. Les CTE matérialisées\n-- n''ont pas d''index entre elles : le plan générique choisit une jointure ensembliste stable.\naccount_rows as materialized (\n  select ou.opportunity_id, ou.score, ou.score_reason\n  from public.opportunity_user ou\n  where ou.user_id = (select public.kairo_uid())\n),\nlive as materialized (\n  select o.id, o.scraped_at, o.company, o.kind, o.source, o.deadline, o.starts_at, o.ends_at,\n         o.remote, o.location\n  from public.opportunity o\n  where o.space = p_space\n    and o.expired_at is null\n    and coalesce(o.duplicate_of, o.id) not in (select m.posting_id from mine m)\n),\n-- Boîte de l''espace : tout ce qui n''a pas de candidature ni n''est retiré, avec les valeurs dérivées.\nbox as materialized (';
  original_marker constant text := E'),\n-- Boîte de l''espace : tout ce qui n''a pas de candidature ni n''est retiré, avec les valeurs dérivées.\nbox as materialized (';
  new_from constant text := E'  from live o\n  left join account_rows ou on ou.opportunity_id = o.id';
  old_from constant text := E'  from public.opportunity o\n  left join public.opportunity_user ou\n    on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())\n  left join mine m on m.posting_id = coalesce(o.duplicate_of, o.id)\n  where o.space = p_space\n    and m.posting_id is null\n    and o.expired_at is null  -- 125 : une annonce retirée n''est plus à trier';
begin
  select pg_get_functiondef(
    'public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure
  ) into definition;
  if position(added_ctes in definition) = 0 or position(new_from in definition) = 0 then
    raise exception 'rollback 217: corps inbox_view inattendu, retour refusé';
  end if;
  definition := replace(replace(definition, added_ctes, original_marker), new_from, old_from);
  execute definition;
end
$rollback$;

alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';

notify pgrst, 'reload schema';
