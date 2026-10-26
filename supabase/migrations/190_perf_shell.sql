-- =============================================================================
-- 190 — Vitesse du shell (chantier perf-2610, 26/10/2026, docs/perf-2610/RAPPORT.md)
--
-- Plainte de Ben du 26/10 : « l'app est méga méga lente ». Mesuré en prod (journaux Supabase,
-- rôle `authenticated`, session de Ben) : chaque chargement complet du shell attend
-- `reseau_network_opportunities` — 1,1 à 8,2 s sous la charge du chargement, 335 ms seule —, et
-- `inbox_view` déborde sur disque (`work_mem` de 2 Mo sur l'instance Micro).
--
-- 1. `reseau_network_opportunities()` : MÊME signature, MÊMES lignes, MÊMES droits. Avant : la
--    clé d'entreprise (`reseau.organization_match_key`, unaccent + deux regexp) était recalculée
--    pour chaque entreprise distincte du catalogue (32 000 offres) à chaque appel, puis comparée
--    aux 5 alias du compte. Maintenant : on part des alias du compte et on SONDE un index sur la
--    clé de chaque offre. La RLS interdit à l'index de servir sous le rôle de l'appelant (la clé
--    passe par une fonction non « leakproof »), d'où une aide `security definer` qui ne rend que
--    des identifiants, pour SES alias, et qui applique elle-même la règle de lecture du catalogue
--    (politique `opportunity_read` : offre privée à soi, ou catalogue hors sources réservées sauf
--    pour le propriétaire) et le paywall. La fonction publique, elle, reste aux droits de
--    l'appelant : elle relit chaque offre sous la RLS — la base revérifie tout.
--      `public.company_key(text)` (152, IMMUTABLE) a le même corps que
--      `reseau.organization_match_key` (024, STABLE) : même clé, égalité seulement, jamais de
--      ressemblance (règle du dépôt). L'index de la 152 est partiel (offres non retirées) ;
--      l'ancienne fonction ne filtrait pas les offres retirées : l'index complet garde ce sens.
--    Puis `shell_bundle` / `reseau_bundle` : le shell et son Réseau en DEUX lectures au lieu de ~30
--    (détail au § 1d) — mêmes lignes, mêmes droits, ancien chemin en repli.
-- 2. `inbox_view(...)` : `work_mem` de 16 Mo pour ses tris (fenêtres, regroupements) — mesuré
--    en prod : plus aucun débord temporaire (~9 Mo écrits par appel avant), ~10-20 % plus court.
-- 3. « Mon CV » : une ligne refusée parce que le compte n'a pas d'abonnement dit
--    `proposal_error = 'paywall'` (« Réservé à l'abonnement Pro ») au lieu de « quota » (le worker
--    rangeait l'absence d'abonnement dans le quota du mois).
--
-- ADDITIVE, sauf un index remplacé par un plus large (même clé, mêmes lectures servies) : un index,
-- trois fonctions nouvelles, un corps remplacé à l'identique de signature, un
-- réglage de fonction, une valeur admise de plus. Rejouable. Aucune donnée touchée.
-- Sans elle : tout marche comme avant (même lenteur) ; le worker retombe sur « closed » si la
-- base refuse « paywall » (scraper/llm_worker.py).
-- Retour arrière : supabase/rollback/190_perf_shell_down.sql.
-- =============================================================================

-- 1a. La clé d'entreprise de TOUTES les offres (retirées comprises), indexée. Elle remplace l'index
-- partiel de la 152 (offres non retirées) : il sert les mêmes lectures (« Repostuler » filtre
-- `expired_at is null` après la sonde), et deux index sur la même clé la feraient calculer deux fois
-- (unaccent + deux regexp) à chaque écriture d'une offre par le scraper.
create index if not exists opportunity_company_key_all_idx
  on public.opportunity (public.company_key(company));
drop index if exists public.opportunity_company_key_idx;

-- 1b. Aide : les offres dont la clé d'entreprise est un alias du compte connecté.
create or replace function public.reseau_network_hits()
returns table (opportunity_id uuid, organization_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select o.id, a.organization_id
  from reseau.organization_alias a
  join public.opportunity o on public.company_key(o.company) = a.match_key
  where a.owner_id = (select auth.uid())
    and a.match_key <> ''
    -- Paywall (140) : sans accès, la RLS du Réseau ne rendrait aucun alias.
    and (select public.kairo_has_access())
    -- Règle de lecture du catalogue = politique `opportunity_read` (070, 106).
    and (o.added_by = (select auth.uid())
         or (o.added_by is null and (not o.owner_only or (select public.kairo_is_owner()))))
$$;

revoke all on function public.reseau_network_hits() from public, anon;
grant execute on function public.reseau_network_hits() to authenticated, service_role;

comment on function public.reseau_network_hits() is
  'Aide de reseau_network_opportunities (190) : offres dont la clé d''entreprise est un alias du compte. Identifiants seulement.';

-- 1c. Même résultat qu'en 032, sans parcourir le catalogue.
create or replace function public.reseau_network_opportunities()
returns table (
  opportunity_id    uuid,
  person_id         uuid,
  organization_id   uuid,
  organization_name text,
  relation_kind     text
)
language sql stable
set search_path = pg_catalog, public, reseau, extensions
as $$
  with open_offers as (
    select o.id, h.organization_id
    from public.reseau_network_hits() h
    -- Relue sous la RLS de l'appelant : l'aide ne décide pas seule de ce qu'il voit.
    join public.opportunity o on o.id = h.opportunity_id
    left join public.opportunity_user ou
      on ou.opportunity_id = o.id and ou.user_id = (select auth.uid())
    where (ou.score is null or ou.score > 0)
      and (o.deadline is null or o.deadline >= current_date)
      and btrim(o.company) <> ''
  )
  select o.id, po.person_id, org.id, org.name, po.relation_kind
  from open_offers o
  join reseau.organization org
    on org.id = o.organization_id
   and org.owner_id = (select auth.uid())
  join reseau.person_organization po
    on po.org_id = org.id
   and po.owner_id = (select auth.uid())
  join reseau.person p
    on p.id = po.person_id
   and p.owner_id = (select auth.uid())
  order by o.id, po.person_id;
$$;

revoke all on function public.reseau_network_opportunities() from public, anon;
grant execute on function public.reseau_network_opportunities() to authenticated, service_role;

-- 1d. Le shell en UNE lecture. Chaque chargement complet lançait ~30 requêtes PostgREST en même
-- temps (shell + Réseau) ; sur l'instance Micro, Kong, PostgREST et Postgres se partagent deux
-- vCPU, et après une pause chaque requête rouvre une connexion froide : mesuré le 26/10, 20
-- lectures triviales en parallèle = 1,2 s à froid, 0,17 s à chaud ; le layout = 8,3 s à froid,
-- 2,6 s à chaud. Ces deux fonctions rendent EXACTEMENT les lignes des lectures qu'elles
-- remplacent (mêmes colonnes, filtres, tris et bornes que `lib/data.ts` → `supabaseBootstrapData`
-- et `lib/reseau/server.ts` → `readNetwork`), sous les droits ET la RLS de l'appelant : l'app
-- les passe aux mêmes fonctions d'analyse. Toute erreur → l'app relit par l'ancien chemin.
-- Le témoin `app/src/lib/__tests__/shell-bundle-rest.test.mts` compare les deux chemins.
create or replace function public.shell_bundle(p_last_visit timestamptz)
returns jsonb
language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    -- Candidatures (APPLICATION_COLUMNS) avec leur offre lue par `my_opportunity` (OPPORTUNITY_COLUMNS).
    'tracked', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.id)
      from (
        select a.id, a.opportunity_id, a.status, a.applied_at, a.last_contact_at, a.next_action,
               a.next_action_date, a.notes, a.current_step, a.next_due_at, a.apply_status, a.dossier,
               a.dossier_hash, a.approved_at, a.submitted_at, a.apply_error, a.captures, a.updated_at,
               (select to_jsonb(m) from (
                  select o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url,
                         o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline,
                         o.starts_at, o.ends_at, o.score, o.score_reason, o.scraped_at
                  from public.my_opportunity o
                  where o.id = a.opportunity_id) m) as opportunity
        from public.application a
      ) t), '[]'::jsonb),
    'activities', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id)
      from public.activity x), '[]'::jsonb),
    -- SCRAPE_RUN_COLUMNS (sans les métriques par board : seul le relevé de couverture).
    'runs', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.started_at desc)
      from (
        select s.id, s.started_at, s.finished_at, s.trigger, s.new_count, s.scored_count, s.alerts_sent,
               s.errors, s.source_metrics -> 'coverage' as coverage
        from public.scrape_run s
        order by s.started_at desc
        limit 30
      ) r), '[]'::jsonb),
    'profile', coalesce((select jsonb_agg(to_jsonb(p)) from (select * from public.profile limit 1) p), '[]'::jsonb),
    -- LLM_JOB_COLUMNS, sans les notes de la Capture ni les bilans des Échéances.
    'llm_jobs', coalesce((
      select jsonb_agg(to_jsonb(j) order by j.created_at desc)
      from (
        select l.id, l.kind, l.backend, l.status, l.attempts, l.created_at, l.started_at, l.finished_at,
               l.run_after, l.last_error, l.payload, l.progress, l.usage
        from public.llm_job l
        where l.kind not in ('capture_extract', 'agenda_extract')
        order by l.created_at desc
        limit 6
      ) j), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.occurred_at desc)
      from (select * from public.application_event order by occurred_at desc limit 2000) e), '[]'::jsonb),
    'inbox_counts', public.inbox_counts(p_last_visit),
    'owner', public.kairo_is_owner(),
    'last_scan', public.catalog_last_scan(),
    'pipeline_pref', coalesce((select jsonb_agg(to_jsonb(pp)) from (select prefs from public.pipeline_pref limit 1) pp), '[]'::jsonb),
    'company_processes', coalesce((
      select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality)
      from public.company_process_list() with ordinality x), '[]'::jsonb),
    'alias_groups', coalesce((
      select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality)
      from public.company_alias_groups() with ordinality x), '[]'::jsonb),
    'reapplies', coalesce((
      select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality)
      from public.company_reapply_list() with ordinality x), '[]'::jsonb),
    -- ECHEANCE_COLUMNS (lib/agenda/echeance.ts).
    'echeances', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.due_day asc nulls last)
      from (
        select c.id, c.kind, c.title, c.company, c.application_id, c.timing, c.precision, c.due_day,
               c.due_at, c.duration_min, c.plan_day, c.platform, c.language, c.link, c.note, c.done_at,
               c.source, c.source_key, c.quote, c.created_at
        from public.echeance c
        order by c.due_day asc nulls last
        limit 2000
      ) e), '[]'::jsonb),
    'targets', coalesce((
      select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality)
      from public.company_target_list() with ordinality x), '[]'::jsonb),
    'interviews', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.held_on desc)
      from (
        select v.id, v.application_id, v.company, v.role, v.title, v.kind, v.held_on, v.platform, v.outcome
        from public.interview v
        order by v.held_on desc
        limit 500
      ) i), '[]'::jsonb),
    'found_marks', coalesce((
      select jsonb_agg(to_jsonb(m))
      from (
        select f.id, f.created_application, f.received_at, f.sender_domain
        from public.mail_message f
        where f.created_application is not null
        limit 2000
      ) m), '[]'::jsonb),
    -- Offres SUIVIES retirées (125) et délais de recandidature de leurs annonces (151).
    'expiries', coalesce((
      select jsonb_agg(to_jsonb(x))
      from (
        select o.id, o.expired_at, o.expired_reason, o.expired_evidence
        from public.application a
        join public.my_opportunity o on o.id = a.opportunity_id
        where o.expired_at is not null
      ) x), '[]'::jsonb),
    'posting_rules', coalesce((
      select jsonb_agg(to_jsonb(x))
      from (
        select o.id, o.reapply_wait, o.reapply_quote
        from public.application a
        join public.opportunity o on o.id = a.opportunity_id
        where o.reapply_quote is not null
      ) x), '[]'::jsonb),
    'access', public.kairo_has_access()
  )
$$;

revoke all on function public.shell_bundle(timestamptz) from public, anon;
grant execute on function public.shell_bundle(timestamptz) to authenticated;

-- 1e. Le Réseau du shell en une lecture, sauf les fiches (`person` et ses liens imbriqués, lus à
-- part comme avant) : organisations, rappels, groupes, liens offre ↔ contact, et les offres de ces
-- liens (avant : une RPC puis 4 à 8 lectures `my_opportunity` par paquets d'identifiants).
create or replace function public.reseau_bundle()
returns jsonb
language sql stable
set search_path = pg_catalog, public, reseau
as $$
  with links as materialized (
    select n.opportunity_id, n.person_id, n.organization_id, n.organization_name, n.relation_kind
    from public.reseau_network_opportunities() n
  )
  select jsonb_build_object(
    'organizations', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.name)
      from (select g.id, g.name, g.kind from reseau.organization g) o), '[]'::jsonb),
    'reminders', coalesce((
      select jsonb_agg(to_jsonb(r))
      from (
        select m.id, m.person_id, m.kind, m.due_date, m.suggested_angle, m.fact_id, m.status
        from reseau.reminder m
        where m.status = 'pending'
      ) r), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'tone', g.tone, 'position', g.position)
                       order by g.position, g.created_at)
      from reseau.person_group g), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'person_id', m.person_id))
      from reseau.person_group_member m), '[]'::jsonb),
    -- Ordre de la RPC (offre, puis contact).
    'links', coalesce((select jsonb_agg(to_jsonb(l) order by l.opportunity_id, l.person_id) from links l), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(to_jsonb(x))
      from (
        select o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url,
               o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline,
               o.starts_at, o.ends_at, o.score, o.score_reason, o.scraped_at
        from public.my_opportunity o
        where o.id in (select l.opportunity_id from links l)
      ) x), '[]'::jsonb)
  )
$$;

revoke all on function public.reseau_bundle() from public, anon;
grant execute on function public.reseau_bundle() to authenticated;

-- 2. Les tris de la vue de l'Inbox en mémoire.
alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';

-- 3. « Réservé à l'abonnement Pro » pour une ligne de « Mon CV ».
alter table public.cv_line drop constraint if exists cv_line_proposal_error_check;
alter table public.cv_line add constraint cv_line_proposal_error_check
  check (proposal_error is null or proposal_error in ('quota', 'cap', 'closed', 'error', 'paywall'));

notify pgrst, 'reload schema';
