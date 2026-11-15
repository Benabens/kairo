-- 217 — Plan stable de l'Inbox profonde sous RLS.
--
-- La fonction SQL est planifiée avec des paramètres génériques. Partir du catalogue puis sonder
-- opportunity_user ligne par ligne rendait le plan très variable malgré l'index 216 (jusqu'au
-- statement_timeout sur les pages profondes). Comme inbox_queue en 215, chaque côté est désormais
-- lu une fois dans une CTE matérialisée : la jointure compte/catalogue se fait sur ces deux jeux
-- sans index et ne peut plus dégénérer en dizaines de milliers de sondes aléatoires.
-- La signature, les filtres, l'ordre et le JSON rendu ne changent pas.

do $migration$
declare
  definition text;
  before_box constant text := E'),\n-- Boîte de l''espace : tout ce qui n''a pas de candidature ni n''est retiré, avec les valeurs dérivées.\nbox as materialized (';
  after_mine constant text := E'),\n-- 217 : notes du compte et catalogue vivant lus chacun une fois. Les CTE matérialisées\n-- n''ont pas d''index entre elles : le plan générique choisit une jointure ensembliste stable.\naccount_rows as materialized (\n  select ou.opportunity_id, ou.score, ou.score_reason\n  from public.opportunity_user ou\n  where ou.user_id = (select public.kairo_uid())\n),\nlive as materialized (\n  select o.id, o.scraped_at, o.company, o.kind, o.source, o.deadline, o.starts_at, o.ends_at,\n         o.remote, o.location\n  from public.opportunity o\n  where o.space = p_space\n    and o.expired_at is null\n    and coalesce(o.duplicate_of, o.id) not in (select m.posting_id from mine m)\n),\n-- Boîte de l''espace : tout ce qui n''a pas de candidature ni n''est retiré, avec les valeurs dérivées.\nbox as materialized (';
  old_from constant text := E'  from public.opportunity o\n  left join public.opportunity_user ou\n    on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())\n  left join mine m on m.posting_id = coalesce(o.duplicate_of, o.id)\n  where o.space = p_space\n    and m.posting_id is null\n    and o.expired_at is null  -- 125 : une annonce retirée n''est plus à trier';
  new_from constant text := E'  from live o\n  left join account_rows ou on ou.opportunity_id = o.id';
begin
  select pg_get_functiondef(
    'public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure
  ) into definition;
  if position(before_box in definition) = 0 or position(old_from in definition) = 0 then
    raise exception '217: corps inbox_view inattendu, migration refusée';
  end if;
  definition := replace(replace(definition, before_box, after_mine), old_from, new_from);
  execute definition;
end
$migration$;

-- create or replace remet les réglages de la fonction à zéro.
alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';

notify pgrst, 'reload schema';
