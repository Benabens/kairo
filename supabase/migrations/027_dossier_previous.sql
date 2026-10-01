-- =============================================================================
-- 027 — Copie du dossier de candidature d'avant une re-préparation (01/10/2026).
--
-- Incident du 01/10 : `apply_plan.py --refresh` a remplacé un dossier dont les
-- réponses saisies par Ben ne se retrouvaient plus dans le nouveau formulaire —
-- sans rien garder de l'ancien. Le planificateur ne détruit plus rien
-- (scraper/apply_plan.py) et, dès qu'une re-préparation change quelque chose,
-- copie ICI le dossier d'avant avec son statut :
--   { replaced_at, apply_status, dossier_hash, approved_at, dossier }
-- `apply_plan.py --restore <application>` le remet en place.
--
-- Additif : une colonne nullable, aucune donnée touchée. Sans elle, le
-- planificateur écrit la copie dans un fichier local (apply/backups/).
--
-- Sécurité : la colonne hérite de la politique de la table (014 puis 026 :
-- `application_authenticated_all`, propriétaire seulement). Depuis la décision de
-- Ben du 01/10, un dossier porte ses réponses aux questions sensibles fermées :
-- cette copie aussi. L'app ne la lit jamais (colonnes nommées, lib/data.ts) ;
-- seul le planificateur local (service_role) l'écrit et la relit.
--
-- Retour arrière : supabase/rollback/027_dossier_previous_down.sql.
-- =============================================================================

alter table public.application
  add column if not exists dossier_previous jsonb;

comment on column public.application.dossier_previous is
  'Dossier d''avant la dernière re-préparation (apply_plan.py) : {replaced_at, apply_status, dossier_hash, approved_at, dossier}. Jamais lu par l''app.';
