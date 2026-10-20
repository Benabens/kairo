-- =============================================================================
-- 171 — Mémoire des annonces lues et écartées (couverture des firmes de tête, 21/10/2026).
--
-- Une page carrière dont la liste ne donne pas le titre (sitemap de Meta : 1 238 adresses
-- numériques le 20/10) oblige à lire chaque annonce pour savoir si elle est étudiante. Le
-- collecteur ne retenait que les annonces GARDÉES : une annonce lue puis écartée était relue à
-- chaque passage (docs/SOURCES.md § 11) — 1 200 pages par jour chez Meta. Cette table retient,
-- par source, les adresses lues et écartées ; le collecteur ne les redemande plus.
--
--   public.source_seen (source, url, seen_at)   écrite par l'ingestion (service_role), lue par
--                                               le scan ; aucun compte n'y a accès.
--
-- Aucune donnée de compte, aucun texte d'annonce : une source et une adresse publique.
-- ADDITIVE, ré-exécutable. Sans elle : les boards qui en ont besoin (`params.needs_memory`,
-- Meta) ne sont pas lus, le scan le dit ; tout le reste tourne comme avant.
-- Retour arrière : supabase/rollback/171_source_seen_down.sql.
-- =============================================================================

create table if not exists public.source_seen (
  source  text        not null,
  url     text        not null,
  seen_at timestamptz not null default now(),
  primary key (source, url)
);

comment on table public.source_seen is
  'Annonces lues puis écartées par le collecteur, par source (migration 171). Scraper seul.';

alter table public.source_seen enable row level security;
-- Aucune politique : ni anon ni authenticated n'y lisent ; service_role passe la RLS.
revoke all on table public.source_seen from public, anon, authenticated;
grant select, insert, update, delete on table public.source_seen to service_role;
