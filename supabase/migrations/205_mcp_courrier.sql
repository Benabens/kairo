-- 205 — MCP Courrier : rouvrir un message écarté pour l'annulation commune, et tenir une annonce
-- déjà suivie hors de l'Inbox même si la candidature porte sur sa copie directe/agrégateur.

create or replace function public.kairo_paywall_guard(p_action text)
returns void
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.kairo_has_access() then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : abonne-toi pour continuer.';
  end if;
end $$;

revoke all on function public.kairo_paywall_guard(text) from public, anon, authenticated;

create or replace function public.mail_reopen(p_id uuid)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare v_msg public.mail_message;
begin
  perform public.kairo_paywall_guard('mail_reopen');
  update public.mail_message m set fate = 'pending', updated_at = now()
   where m.id = p_id and m.user_id = (select auth.uid()) and m.fate = 'dismissed'
  returning * into v_msg;
  if v_msg.id is null then
    raise exception using errcode = '42501', message = 'Message introuvable, ou plus écarté.';
  end if;
  return v_msg;
end $$;

revoke all on function public.mail_reopen(uuid) from public, anon, service_role;
grant execute on function public.mail_reopen(uuid) to authenticated;

create or replace function public.kairo_same_posting(p_left uuid, p_right uuid)
returns boolean
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(l.duplicate_of, l.id) = coalesce(r.duplicate_of, r.id)
  from public.opportunity l, public.opportunity r
  where l.id = p_left and r.id = p_right
$$;

revoke all on function public.kairo_same_posting(uuid, uuid) from public, anon;
grant execute on function public.kairo_same_posting(uuid, uuid) to authenticated, service_role;

-- Les deux fonctions 199 sont longues et restent leur source de vérité. Cette migration remplace
-- seulement leurs anti-jointures exactes, et échoue si leur définition a divergé au lieu de faire
-- croire que la correction est active.
do $$
declare
  v_oid regprocedure;
  v_def text;
  v_new text;
begin
  v_oid := 'public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure;
  v_def := pg_get_functiondef(v_oid);
  v_new := replace(v_def,
    'and not exists (select 1 from public.application a where a.opportunity_id = o.id and a.user_id = (select public.kairo_uid()))',
    'and not exists (select 1 from public.application a where a.user_id = (select public.kairo_uid()) and public.kairo_same_posting(a.opportunity_id, o.id))');
  if v_new = v_def and position('public.kairo_same_posting(a.opportunity_id, o.id)' in v_def) = 0 then
    raise exception '205: anti-jointure inbox_view introuvable';
  end if;
  if v_new <> v_def then execute v_new; end if;

  v_oid := 'public.inbox_queue(date,integer,text,text,text,text,integer,boolean,text[])'::regprocedure;
  v_def := pg_get_functiondef(v_oid);
  v_new := replace(v_def,
    'select a.opportunity_id from public.application a where a.user_id = (select public.kairo_uid())',
    'select coalesce(o.duplicate_of, o.id) as opportunity_id from public.application a join public.opportunity o on o.id = a.opportunity_id where a.user_id = (select public.kairo_uid())');
  v_new := replace(v_new, 'left join mine m on m.opportunity_id = o.id',
                           'left join mine m on m.opportunity_id = coalesce(o.duplicate_of, o.id)');
  if v_new = v_def and position('coalesce(o.duplicate_of, o.id)' in v_def) = 0 then
    raise exception '205: anti-jointure inbox_queue introuvable';
  end if;
  if v_new <> v_def then execute v_new; end if;
end $$;
