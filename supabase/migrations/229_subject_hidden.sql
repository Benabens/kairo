-- =============================================================================
-- 229 — Retirer un sujet de « Mes compétences » (30/11/2026, chantier « competences-ux2 »,
-- docs/plans/competences-ux2.md ; choix de Ben dans le labo : « ⋯ au survol »).
--
--   subject_course.hidden_at   le sujet est sorti de la liste (« Retirer de la liste ») : son cours,
--                              ses ajouts, ses lignes liées et ses questions restent ; il revient par
--                              « Afficher » en bas de la liste, puis « Remettre dans la liste »
--                              (hidden_at = null). Retirer un sujet qui n'a pas encore de cours le
--                              crée vide, comme un ajout ou une ligne liée.
--
-- CONFIDENTIALITÉ : une colonne de plus sur une table déjà au compte seul (RLS + paywall, 224) ;
-- l'export la reprend d'office (catalogue sans liste blanche pour subject_course).
-- ADDITIVE. Sans elle, l'app tourne : « Retirer de la liste » n'apparaît pas dans le menu ⋯.
-- Retour arrière : supabase/rollback/229_subject_hidden_down.sql.
-- =============================================================================

alter table public.subject_course add column if not exists hidden_at timestamptz;

notify pgrst, 'reload schema';
