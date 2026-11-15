-- Restaure mot pour mot la définition d'inbox_page conservée avant la migration 219.
do $rollback$
declare definition text;
begin
  select pg_get_functiondef(
    'public.inbox_page_218_rollback(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure
  ) into definition;
  drop function public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer);
  definition := replace(definition, 'FUNCTION public.inbox_page_218_rollback(', 'FUNCTION public.inbox_page(');
  execute definition;
end
$rollback$;

revoke all on function public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer) from public,anon;
grant execute on function public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer) to authenticated,service_role;
drop function public.inbox_page_218_rollback(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer);
drop index if exists public.opportunity_user_inbox_score_cover_idx;
notify pgrst, 'reload schema';
