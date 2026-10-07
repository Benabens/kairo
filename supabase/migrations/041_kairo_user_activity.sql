-- 041_kairo_user_activity.sql — lancement public, chantier 2 (IA pour tous). ADDITIVE.
--
-- La notation du jour ne tourne que pour les comptes ACTIFS : abonnés Pro, ou gratuits
-- connectés depuis moins de 30 jours (scraper/llm_worker.py : active_accounts). Un compte
-- gratuit endormi ne doit plus rien coûter. Nouvelle vue, lue par le worker seulement
-- (service_role) ; `kairo_users` (016) n'est pas touchée.
--
-- Sans cette migration le worker `sdk` ne peut pas enfiler la notation du jour (il le dit
-- dans son journal et réessaie chaque heure ; la file, elle, continue) : à appliquer AVANT
-- de démarrer le worker.

create or replace view public.kairo_user_activity with (security_invoker = false) as
  select id, lower(email) as email, last_sign_in_at from auth.users;
revoke all on public.kairo_user_activity from public, anon, authenticated;
grant select on public.kairo_user_activity to service_role;
