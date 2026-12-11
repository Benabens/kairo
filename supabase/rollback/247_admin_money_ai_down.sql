-- Retour arrière de 247 (admin v2, lot 3). Deux fonctions en lecture, rien d'autre : l'app y retombe
-- seule (PGRST202 → les sections concernées affichent « — » et une phrase).
drop function if exists public.admin_money_detail();
drop function if exists public.admin_ai_detail();
notify pgrst, 'reload schema';
