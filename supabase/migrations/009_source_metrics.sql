-- Mesures par fournisseur (pilote JSearch, puis futures sources) conservées
-- dans l'historique des runs pour comparer le gain net après dédoublonnage.
alter table scrape_run
  add column if not exists source_metrics jsonb not null default '{}'::jsonb;
