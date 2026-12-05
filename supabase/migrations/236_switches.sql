-- 236 — Interrupteurs : couper une fonction de Kairo sans redéployer (chantier analytics-hygiene,
-- docs/SWITCHES.md).
--
-- Suppose : 034 (kairo_config), 014/030 (kairo_is_owner). ADDITIVE : une table, trois fonctions ;
-- rien n'est retiré, rien ne change à l'application (tout est allumé).
--
-- Cinq interrupteurs : scan (passes du scraper, bouton « Scanner »), ai_scoring (le worker ne prend
-- plus aucun job d'IA ; ce qui est enfilé attend), gmail_sync (synchronisation et connexion Gmail),
-- mcp_write (outils MCP qui écrivent), signups (= kairo_config.signup_open, qu'on ne double pas :
-- le trigger d'inscription le lit déjà).
--
-- Lecture : `kairo_switches()` pour tous (anon compris : l'écran de connexion le lit ; rien de
-- secret). Les lecteurs gardent la valeur 60 s et considèrent un interrupteur ALLUMÉ si la lecture
-- échoue (une panne de la base ne doit pas tout couper ; une coupure voulue prend effet en
-- une minute au plus).
-- Écriture : `kairo_switch_set(nom, allumé, raison)` — propriétaire ou service seulement.
--     select public.kairo_switch_set('ai_scoring', false, 'dépense anormale');
-- Retour arrière : supabase/rollback/236_switches_down.sql.

create table if not exists public.kairo_switch (
  name       text primary key check (name in ('scan', 'ai_scoring', 'gmail_sync', 'mcp_write')),
  enabled    boolean not null default true,
  reason     text check (reason is null or char_length(reason) <= 200),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
comment on table public.kairo_switch is
  'Interrupteurs globaux (236, docs/SWITCHES.md). Lecture : kairo_switches(). Écriture : kairo_switch_set().';

insert into public.kairo_switch (name) values ('scan'), ('ai_scoring'), ('gmail_sync'), ('mcp_write')
on conflict (name) do nothing;

alter table public.kairo_switch enable row level security;
revoke all on public.kairo_switch from public, anon, authenticated;

-- L'état des cinq, en un objet {nom: booléen}. Un interrupteur absent de la table est allumé.
create or replace function public.kairo_switches()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'scan',       coalesce((select s.enabled from public.kairo_switch s where s.name = 'scan'), true),
    'ai_scoring', coalesce((select s.enabled from public.kairo_switch s where s.name = 'ai_scoring'), true),
    'gmail_sync', coalesce((select s.enabled from public.kairo_switch s where s.name = 'gmail_sync'), true),
    'mcp_write',  coalesce((select s.enabled from public.kairo_switch s where s.name = 'mcp_write'), true),
    'signups',    coalesce((select c.signup_open from public.kairo_config c limit 1), false)
  )
$$;
revoke all on function public.kairo_switches() from public;
grant execute on function public.kairo_switches() to anon, authenticated, service_role;

-- Le détail (raison, date) : propriétaire ou service.
create or replace function public.kairo_switch_details()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (coalesce((select auth.role()), '') = 'service_role' or public.kairo_is_owner()) then
    raise exception 'réservé au propriétaire' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', s.name, 'enabled', s.enabled, 'reason', s.reason, 'updated_at', s.updated_at)
             order by s.name), '[]'::jsonb)
      from public.kairo_switch s
  ) || jsonb_build_array(jsonb_build_object(
         'name', 'signups',
         'enabled', coalesce((select c.signup_open from public.kairo_config c limit 1), false),
         'reason', null,
         'updated_at', (select c.updated_at from public.kairo_config c limit 1)));
end
$$;
revoke all on function public.kairo_switch_details() from public, anon;
grant execute on function public.kairo_switch_details() to authenticated, service_role;

create or replace function public.kairo_switch_set(p_name text, p_enabled boolean, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (coalesce((select auth.role()), '') = 'service_role' or public.kairo_is_owner()) then
    raise exception 'réservé au propriétaire' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'état manquant' using errcode = '22004';
  end if;
  if p_name = 'signups' then
    update public.kairo_config set signup_open = p_enabled where true;
  elsif p_name in ('scan', 'ai_scoring', 'gmail_sync', 'mcp_write') then
    insert into public.kairo_switch (name, enabled, reason, updated_at, updated_by)
    values (p_name, p_enabled, nullif(left(p_reason, 200), ''), now(), (select auth.uid()))
    on conflict (name) do update
      set enabled = excluded.enabled, reason = excluded.reason,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  else
    raise exception 'interrupteur inconnu : %', p_name using errcode = '22023';
  end if;
  return public.kairo_switches();
end
$$;
revoke all on function public.kairo_switch_set(text, boolean, text) from public, anon;
grant execute on function public.kairo_switch_set(text, boolean, text) to authenticated, service_role;
