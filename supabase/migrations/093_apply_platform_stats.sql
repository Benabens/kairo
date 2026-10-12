-- =============================================================================
-- 093 — Taux de réussite de « Candidater » par plateforme (chantier 3, 12/10/2026).
--
--   Une fonction pour la page d'administration du propriétaire : par plateforme, combien de
--   candidatures le copilote (extension) et le cloud (kairo-apply) ont préparées, envoyées,
--   ou vues bloquées — et pourquoi. Tous comptes confondus.
--
--   Ce qu'elle rend : des COMPTES, par (canal, étape, plateforme, issue, raison). Jamais un
--   identifiant de compte, de candidature ou d'offre, jamais un nom d'entreprise, jamais une
--   réponse. Les raisons sont des codes fermés : `copilot_run.blocked_reason` (080) et
--   `apply_job.result.reason` (scraper/apply_worker.py, `REASONS`).
--
--   Qui l'appelle : le propriétaire seulement (`kairo_is_owner()`). `security definer` :
--   elle lit au-delà de la RLS du compte, d'où la garde en tête et le refus de `anon`.
--
--   Issues (une ligne compte une fois) :
--     sent      — envoyée (copilote : confirmation vue ; cloud : envoi terminé)
--     ready     — préparée, pas (encore) envoyée
--     blocked   — arrêtée ; `reason` dit pourquoi
--     abandoned — fermée par la personne (cloud : travail annulé)
--     pending   — en route ; `reason` : `queued` (jamais ouverte), `interrupted`, ou vide
--   `prepared` : parmi ces `n`, combien étaient remplies (une candidature préparée puis
--   abandonnée compte dans les deux).
--
--   Plateforme : celle du formulaire quand le remplissage l'a reconnue ; sinon celle de
--   l'OFFRE — sa source (`ats:greenhouse:acme` → greenhouse), l'hôte de son annonce
--   (greenhouse.io, lever.co), à défaut la famille de la source (`linkedin`) ; sinon `unknown`.
--   Jamais lue dans le dossier de candidature : aucune fonction SQL ne relit cette colonne,
--   qui porte des réponses sensibles (garde `scraper/tests/test_dossier_rls_db.py`).
--
-- Suppose : 030 (`kairo_is_owner`), 051 (`apply_job`), 080 (`copilot_run`). ADDITIVE et
-- rejouable : une fonction, aucune table, aucune donnée touchée.
-- Retour arrière : supabase/rollback/093_apply_platform_stats_down.sql.
-- =============================================================================

create or replace function public.apply_platform_stats(p_days int default 30)
returns table (channel text, step text, platform text, outcome text, reason text, n bigint, prepared bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.kairo_is_owner() then
    raise exception using errcode = '42501', message = 'Réservé au propriétaire.';
  end if;

  return query
  with family as (
    -- La plateforme d'après l'offre : sa source, l'hôte de son annonce, la famille de sa source.
    select a.id as application_id,
           case
             when o.source like 'ats:%' then nullif(split_part(o.source, ':', 2), '')
             when o.url ~* '^https://([a-z0-9-]+\.)*greenhouse\.io(/|$)' then 'greenhouse'
             when o.url ~* '^https://jobs\.(eu\.)?lever\.co/' then 'lever'
             else nullif(split_part(o.source, ':', 1), '')
           end as offer_platform
      from public.application a
      left join public.opportunity o on o.id = a.opportunity_id
  ),
  runs as (
    select 'copilot'::text as channel,
           'fill'::text as step,
           coalesce(r.provider, f.offer_platform, 'unknown') as platform,
           case
             when r.state = 'submitted' then 'sent'
             when r.state in ('review', 'unconfirmed') then 'ready'
             when r.state = 'blocked' then 'blocked'
             when r.state = 'abandoned' then 'abandoned'
             else 'pending'
           end as outcome,
           case
             when r.state = 'blocked' then r.blocked_reason
             when r.state in ('queued', 'interrupted') then r.state
           end as reason,
           (r.counts is not null or r.state in ('review', 'unconfirmed', 'submitted')) as prepared
      from public.copilot_run r
      left join family f on f.application_id = r.application_id
     where r.created_at >= v_since
  ),
  jobs as (
    select 'cloud'::text as channel,
           j.kind as step,
           coalesce(f.offer_platform, 'unknown') as platform,
           case
             when j.status in ('failed', 'needs_human') then 'blocked'
             when j.status = 'cancelled' then 'abandoned'
             when j.status in ('queued', 'running') then 'pending'
             when j.kind = 'send' then 'sent'
             -- Un essai à blanc terminé mais pas concluant n'est pas une candidature prête.
             when j.kind = 'dry_run' and coalesce((j.result ->> 'ok')::boolean, false) is not true then 'blocked'
             else 'ready'
           end as outcome,
           case
             when j.status in ('failed', 'needs_human') then coalesce(nullif(left(j.result ->> 'reason', 40), ''), j.status)
             when j.status = 'done' and j.kind = 'dry_run' and coalesce((j.result ->> 'ok')::boolean, false) is not true
               then coalesce(nullif(left(j.result ->> 'reason', 40), ''), 'dry_run_failed')
             when j.status = 'queued' then 'queued'
           end as reason,
           (j.status = 'done' and (j.kind <> 'dry_run' or coalesce((j.result ->> 'ok')::boolean, false))) as prepared
      from public.apply_job j
      left join family f on f.application_id = j.application_id
     where j.created_at >= v_since
  )
  select x.channel, x.step, x.platform, x.outcome, x.reason,
         count(*)::bigint as n,
         count(*) filter (where x.prepared)::bigint as prepared
    from (select * from runs union all select * from jobs) x
   group by x.channel, x.step, x.platform, x.outcome, x.reason
   order by x.channel, x.platform, x.step, x.outcome, x.reason;
end;
$$;

revoke all on function public.apply_platform_stats(int) from public, anon;
grant execute on function public.apply_platform_stats(int) to authenticated;

comment on function public.apply_platform_stats(int) is
  'Taux de réussite de Candidater par plateforme (copilote et cloud), tous comptes : des comptes seulement. Propriétaire uniquement.';
