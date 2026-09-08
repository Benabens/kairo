-- Correction qualité : la fonctionnalité « Échéances » était morte parce que
-- `deadline` servait de fourre-tout. Les sources d'événements (MLH, Devpost,
-- confs.tech) y mettaient la DATE DE DÉBUT faute de colonnes dédiées ; les
-- corrections 006/007 ont tout passé à NULL sans corriger le modèle → plus
-- aucune échéance affichée, et le nettoyage `deadline < now` ne matchait plus
-- jamais (316 hackathons expirés accumulés).
--
-- Modèle corrigé :
--   deadline  = date limite de CANDIDATURE / inscription uniquement (CFP…)
--   starts_at = début de l'événement (hackathon, conférence, fenêtre de soumission)
--   ends_at   = fin de l'événement — sert à archiver le passé
-- Aucune des trois n'est jamais déduite d'une autre ; NULL = inconnu, jamais inventé.

alter table opportunity add column if not exists starts_at date;
alter table opportunity add column if not exists ends_at   date;

create index if not exists opportunity_starts_at_idx on opportunity (starts_at) where starts_at is not null;
create index if not exists opportunity_ends_at_idx   on opportunity (ends_at)   where ends_at   is not null;

comment on column opportunity.deadline  is 'Date limite de candidature/inscription uniquement — jamais une date d''événement.';
comment on column opportunity.starts_at is 'Début de l''événement (hackathon, conférence, fenêtre de soumission). NULL si inconnu.';
comment on column opportunity.ends_at   is 'Fin de l''événement ; base de l''archivage du passé. NULL si inconnu.';

-- Le backfill des lignes existantes (dates extraites des descriptions) est fait
-- par `scraper/backfill_dates.py` (dry-run par défaut), pas en SQL : le format
-- Devpost (« Soumissions : Jul 27 - 29, 2026 ») exige le parseur Python.
