-- =============================================================================
-- 092 — Faisabilité, étape 3 : la lecture d'un compte garde la note d'intérêt et la
--       note corrigée côte à côte (12/10/2026). Contrat : docs/RANKING.md.
--
-- ADDITIVE et compatible avec le code en prod : `score` et `score_reason` restent ce
-- que l'app affiche et trie (inbox_view, alertes). Ce qui change est leur CONTENU, écrit
-- par le scraper : la note d'intérêt de l'IA corrigée par le lieu, le niveau et la langue.
--
--   opportunity_user.base_score    la note d'intérêt (celle de l'IA, ou 0 des règles),
--                                  jamais corrigée. NULL sur une lecture d'avant ce
--                                  chantier : `rerank.py` y recopie `score` une fois ;
--   opportunity_user.base_reason   sa raison, telle que l'IA l'a écrite ;
--   opportunity_user.rank_version  empreinte du barème de faisabilité et des champs du
--                                  profil qu'il lit (scoring/feasibility.py). NULL = pas
--                                  encore recalculée. `score_version` garde son sens :
--                                  l'empreinte de la note d'IA (qui dit quoi renoter) ;
--   opportunity_user.rank_flags    ce que le calcul a relevé : geo:visa, geo:hors-zone,
--                                  visa:sponsorisé, visa:refusé, niveau:trop-haut,
--                                  niveau:à-vérifier, langue:non-parlée, doublon.
--
--   my_opportunity                 la vue rend ces colonnes et les faits du catalogue
--                                  (091) en plus, à la fin : les colonnes existantes ne
--                                  bougent pas.
--
-- Aucune donnée n'est réécrite ici : le recalcul est fait par `rerank.py`, que Cowork
-- lance après le déploiement du code. Ré-exécutable.
-- Retour arrière : supabase/rollback/092_opportunity_user_rank_down.sql.
-- =============================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'opportunity'
                    and column_name = 'duplicate_of') then
    raise exception '092 : appliquer d''abord la migration 091 (faits du catalogue)';
  end if;
end $$;

alter table public.opportunity_user add column if not exists base_score   int;
alter table public.opportunity_user add column if not exists base_reason  text;
alter table public.opportunity_user add column if not exists rank_version text;
alter table public.opportunity_user add column if not exists rank_flags   text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'opportunity_user_base_score_check') then
    alter table public.opportunity_user add constraint opportunity_user_base_score_check
      check (base_score between 0 and 100);
  end if;
end $$;

comment on column public.opportunity_user.base_score is
  'Note d''intérêt avant faisabilité (IA, ou 0 des règles). `score` = cette note corrigée par rerank.';
comment on column public.opportunity_user.base_reason is
  'Raison de la note d''intérêt, telle qu''écrite par l''IA.';
comment on column public.opportunity_user.rank_version is
  'Empreinte du barème de faisabilité + champs du profil lus. NULL = lecture à recalculer.';
comment on column public.opportunity_user.rank_flags is
  'Relevés du calcul de faisabilité (geo:visa, niveau:trop-haut, langue:non-parlée, doublon…).';

-- Ce que `rerank.py` reprend pour un compte : les lectures d'une autre version.
create index if not exists opportunity_user_rank_idx on public.opportunity_user (user_id, rank_version);

-- -----------------------------------------------------------------------------
-- La vue : mêmes colonnes, dans le même ordre, puis les nouvelles. Même règle de
-- visibilité que la 031 (tenue égale à la politique `opportunity_read` par
-- test_tenancy_db.py).
-- -----------------------------------------------------------------------------
create or replace view public.my_opportunity
with (security_invoker = true) as
select
  o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url, o.description,
  o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline, o.starts_at, o.ends_at,
  o.scraped_at, o.dedupe_hash, o.deadline_llm_checked_at, o.requirements, o.requirements_checked_at,
  o.added_by, o.owner_only,
  ou.score, ou.score_reason, ou.score_version, ou.rule_action,
  coalesce(ou.rule_flags, '{}'::text[]) as rule_flags,
  ou.fit_verdict, ou.fit_gaps, ou.skill_gaps, ou.fit_checked_at, ou.alerted_at,
  o.signals, o.cluster_key, o.duplicate_of,
  ou.base_score, ou.base_reason, ou.rank_version,
  coalesce(ou.rank_flags, '{}'::text[]) as rank_flags
from public.opportunity o
left join public.opportunity_user ou
  on ou.opportunity_id = o.id
 and ou.user_id = (select public.kairo_uid())
where o.added_by = (select public.kairo_uid())
   or (o.added_by is null
       and (not o.owner_only or (select public.kairo_uid()) = (select public.kairo_owner_id())));

revoke all on public.my_opportunity from anon, authenticated;
grant select on public.my_opportunity to authenticated, service_role;

notify pgrst, 'reload schema';
