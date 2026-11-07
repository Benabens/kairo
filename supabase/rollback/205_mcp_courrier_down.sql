-- Retour arrière de 205 : remettre les anti-jointures exactes de la 199 d'origine.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure);
  v_def := replace(v_def,
    'and not exists (select 1 from public.application a where a.user_id = (select public.kairo_uid()) and public.kairo_same_posting(a.opportunity_id, o.id))',
    'and not exists (select 1 from public.application a where a.opportunity_id = o.id and a.user_id = (select public.kairo_uid()))');
  execute v_def;

  v_def := pg_get_functiondef('public.inbox_queue(date,integer,text,text,text,text,integer,boolean,text[])'::regprocedure);
  v_def := replace(v_def,
    'select coalesce(o.duplicate_of, o.id) as opportunity_id from public.application a join public.opportunity o on o.id = a.opportunity_id where a.user_id = (select public.kairo_uid())',
    'select a.opportunity_id from public.application a where a.user_id = (select public.kairo_uid())');
  v_def := replace(v_def, 'left join mine m on m.opportunity_id = coalesce(o.duplicate_of, o.id)',
                            'left join mine m on m.opportunity_id = o.id');
  execute v_def;
end $$;

drop function if exists public.mail_reopen(uuid);
drop function if exists public.kairo_paywall_guard(text);
drop function if exists public.kairo_same_posting(uuid, uuid);
