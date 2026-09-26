-- « Candidater » phase 1 (26/09/2026) — dossier de candidature préparé par Kairo,
-- relu et validé par Ben dans l'app, envoyé par un exécuteur LOCAL (apply_runner.py).
-- Additif : la table application garde sa colonne `status` (kanban) ; la préparation
-- vit dans des colonnes à part. Une seule candidature par offre : unique(opportunity_id)
-- existe déjà (001). Le dossier ne contient JAMAIS de donnée sensible (EEO, droit au
-- travail) : ces valeurs sont injectées à l'envoi depuis le profil local.
alter table public.application
  add column if not exists apply_status text
    check (apply_status in ('queued','drafted','ready','approved','submitting','submitted','failed','needs_human')),
  add column if not exists dossier        jsonb,
  add column if not exists dossier_hash   text,
  add column if not exists approved_at    timestamptz,
  add column if not exists submitted_at   timestamptz,
  add column if not exists apply_error    text,
  add column if not exists captures       jsonb;

create index if not exists application_apply_status_idx on public.application (apply_status)
  where apply_status is not null;
