-- Extraction LLM des deadlines de candidature (option B, 17/09/2026).
--
-- L'extracteur par règles (scraper/deadlines.py) ne lit que les formules
-- explicites. Les annonces AVEC description mais SANS deadline sont relues
-- par un LLM local gratuit (scraper/deadlines_llm.py, backend claude-cli),
-- par lots, avec reprise. Pour reprendre sans relire deux fois la même
-- annonce — y compris quand le LLM n'a rien trouvé, ce qui est l'issue la
-- plus fréquente — on mémorise la date du contrôle.
--
--   deadline_llm_checked_at = NULL   → jamais relue par le LLM (candidate)
--                           = date   → relue ; `deadline` reste NULL si rien
--                                      de sûr n'a été lu (jamais inventé)
--
-- Colonne additive, nullable : aucune donnée existante n'est modifiée.

alter table opportunity add column if not exists deadline_llm_checked_at timestamptz;

comment on column opportunity.deadline_llm_checked_at is
  'Dernière relecture LLM de la description à la recherche d''une deadline de candidature. NULL = jamais relue.';
