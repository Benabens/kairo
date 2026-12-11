-- 248_admin_health.sql — admin v2, lot 4 : l'onglet « Santé » et les actions rapides ⌘K (11/12/2026).
-- ADDITIVE : trois fonctions, et la liste des actions du journal d'administration élargie d'une valeur
-- (`switch_set`). Aucune table, aucune colonne, aucune donnée modifiée. Retour arrière :
-- supabase/rollback/248_admin_health_down.sql. Plan : docs/plans/admin-lot-4.md § Données.
--
--  1. `admin_health()` (lecture) : l'onglet Santé en un seul jsonb — dernière sentinelle avec son étape
--     « crons » (statut, phrase, mesures : âge du dernier passage de chaque cron), dernier scan du matin
--     et dernière passe de la journée (`scrape_run`, lancés par le cron), dernier résumé du matin (relevé du
--     quota, sa dernière étape), file de l'IA (en attente, plus ancien, en cours, bloqués), échecs 14 jours
--     par cause AVEC leurs travaux (pour « Rejouer cette cause »), quota et mode sobre, interrupteurs,
--     suppressions de compte non finies, comptes suspendus et leur raison.
--  2. `admin_account_search(p_query, p_limit)` (lecture) : la recherche de la palette, par adresse ou nom,
--     8 lignes au plus ; jamais la liste entière (deux caractères au moins).
--  3. `admin_switch_set(p_name, p_enabled)` (écriture) : bascule l'un des quatre interrupteurs (pas les
--     inscriptions, qui ont leur réglage) par `kairo_switch_set` (236), puis l'inscrit au journal.
--
-- Garde : `kairo_private.admin_guard()` en tête de chaque fonction (propriétaire seul, jamais un jeton
-- MCP, jamais pendant une vue lecture seule) ; `security definer` car les tables lues sont fermées à la
-- Data API.

-- ------------------------------------------------------------------------------------------------
-- 0. Journal : une action de plus (élargit la liste fermée de la 241, rien n'est retiré)
-- ------------------------------------------------------------------------------------------------
alter table public.admin_audit_log drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log add constraint admin_audit_log_action_check check (action in (
  'gift_months', 'block', 'unblock', 'view_as_start', 'view_as_stop', 'job_replay', 'account_delete', 'switch_set'));

-- ------------------------------------------------------------------------------------------------
-- 1. Santé
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  return jsonb_build_object(
    'sentinel', (
      select jsonb_build_object(
               'started_at', r.started_at, 'finished_at', r.finished_at, 'ok', r.ok,
               'failed', coalesce((select jsonb_agg(st ->> 'id') from jsonb_array_elements(r.steps) st
                                    where st ->> 'status' = 'fail'), '[]'::jsonb),
               'crons', (select jsonb_build_object('status', st ->> 'status', 'detail', st ->> 'detail',
                                                   'metrics', coalesce(st -> 'metrics', '{}'::jsonb))
                           from jsonb_array_elements(r.steps) st where st ->> 'id' = 'crons' limit 1))
        from public.sentinel_run r order by r.started_at desc limit 1),
    -- Le scan du matin et les passes de la journée (`source_metrics.scope = 'season'`, run.py) : ceux
    -- que le cron a lancés (un scan lancé à la main ne dit pas que le cron a tourné).
    'scan', (
      select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at,
                                'new_count', r.new_count, 'errors', jsonb_array_length(r.errors))
        from public.scrape_run r
       where r.trigger = 'cron' and coalesce(r.source_metrics ->> 'scope', '') <> 'season'
       order by r.started_at desc limit 1),
    'season', (
      select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at,
                                'new_count', r.new_count, 'errors', jsonb_array_length(r.errors))
        from public.scrape_run r
       where r.trigger = 'cron' and r.source_metrics ->> 'scope' = 'season'
       order by r.started_at desc limit 1),
    -- Le résumé du matin finit par le relevé du quota (`quota_guard.py`), qui date son passage.
    'digest_at', (select c.quota_guard -> 'at' from public.kairo_config c limit 1),
    'queue', (
      select jsonb_build_object(
               'waiting', count(*) filter (where j.status in ('queued', 'waiting')),
               'oldest_waiting_at', min(coalesce(j.run_after, j.created_at)) filter (where j.status in ('queued', 'waiting')),
               'running', count(*) filter (where j.status = 'running'),
               'stuck', count(*) filter (where kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)))
        from public.llm_job j
       where j.status in ('queued', 'waiting', 'running')),
    -- Échecs 14 jours par cause, avec leurs travaux (200 au plus par cause : ce que « Rejouer » relance).
    'failed', coalesce((
      select jsonb_agg(jsonb_build_object('kind', f.kind, 'count', f.n, 'ids', f.ids) order by f.n desc)
        from (select coalesce(j.error_kind, 'unknown') as kind, count(*) as n,
                     (array_agg(j.id order by coalesce(j.finished_at, j.created_at) desc))[1:200] as ids
                from public.llm_job j
               where j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days'
               group by 1) f), '[]'::jsonb),
    'quota', (select jsonb_build_object('sober_mode', c.sober_mode, 'at', c.quota_guard -> 'at',
                                        'cycle', c.quota_guard -> 'cycle', 'last', c.quota_guard -> 'last')
                from public.kairo_config c limit 1),
    'switches', public.kairo_switch_details(),
    -- Suppressions non finies (en cours, ou arrêtées : la fenêtre de 15 min de la 240 est passée).
    'deletions', coalesce((
      select jsonb_agg(jsonb_build_object('account_id', d.account_id, 'email', u.email, 'actor', d.actor,
                                          'started_at', d.started_at) order by d.started_at desc)
        from public.account_deletion d
        left join auth.users u on u.id = d.account_id
       where d.finished_at is null), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', b.user_id, 'email', u.email, 'reason', b.reason,
                                          'blocked_at', b.blocked_at) order by b.blocked_at desc)
        from public.account_block b
        join auth.users u on u.id = b.user_id), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_health() from public, anon;
grant execute on function public.admin_health() to authenticated;
comment on function public.admin_health() is
  'Administration › Santé (248) : tâches planifiées, file de l''IA, échecs par cause, quota, interrupteurs, support. Propriétaire seul (admin_guard).';

-- ------------------------------------------------------------------------------------------------
-- 2. Recherche de compte (palette ⌘K)
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_account_search(p_query text, p_limit integer default 8)
returns table (user_id uuid, email text, name text, is_owner boolean, blocked boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  q text := lower(btrim(coalesce(p_query, '')));
  pattern text;
begin
  perform kairo_private.admin_guard();
  if char_length(q) < 2 then
    return;
  end if;
  -- La saisie est un texte, jamais un motif : % et _ échappés.
  pattern := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  select u.id, u.email::text,
         nullif(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), ''),
         u.id = public.kairo_owner_id(),
         exists (select 1 from public.account_block b where b.user_id = u.id)
    from auth.users u
   where not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
     and (lower(u.email) like pattern
          or lower(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')) like pattern)
   -- L'adresse qui commence par la saisie d'abord, puis la plus courte.
   order by (lower(u.email) like replace(pattern, '%', '') || '%') desc, char_length(u.email), u.email
   limit least(greatest(coalesce(p_limit, 8), 1), 20);
end;
$$;
revoke all on function public.admin_account_search(text, integer) from public, anon;
grant execute on function public.admin_account_search(text, integer) to authenticated;
comment on function public.admin_account_search(text, integer) is
  'Administration › palette ⌘K (248) : comptes par adresse ou nom, 2 caractères au moins, 20 lignes au plus. Propriétaire seul (admin_guard).';

-- ------------------------------------------------------------------------------------------------
-- 3. Interrupteurs : bascule journalisée
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_switch_set(p_name text, p_enabled boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  was boolean;
begin
  perform kairo_private.admin_guard();
  if p_name is null or p_name not in ('scan', 'ai_scoring', 'gmail_sync', 'mcp_write') then
    raise exception using errcode = '22023', message = 'Interrupteur inconnu.';
  end if;
  if p_enabled is null then
    raise exception using errcode = '22004', message = 'État manquant.';
  end if;
  was := coalesce((public.kairo_switches() ->> p_name)::boolean, true);
  -- Rien à faire (déjà dans cet état) : ni écriture, ni ligne au journal.
  if was = p_enabled then
    return public.kairo_switches();
  end if;
  perform public.kairo_switch_set(p_name, p_enabled, case when p_enabled then null else 'coupé depuis l''administration' end);
  perform kairo_private.admin_log('switch_set', null, jsonb_build_object('name', p_name, 'enabled', p_enabled));
  return public.kairo_switches();
end;
$$;
revoke all on function public.admin_switch_set(text, boolean) from public, anon;
grant execute on function public.admin_switch_set(text, boolean) to authenticated;
comment on function public.admin_switch_set(text, boolean) is
  'Administration › Santé (248) : coupe ou rallume un interrupteur (236) et l''inscrit au journal. Propriétaire seul (admin_guard).';

notify pgrst, 'reload schema';
