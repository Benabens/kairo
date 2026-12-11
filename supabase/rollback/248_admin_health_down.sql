-- Retour arrière de 248 (admin v2, lot 4). Trois fonctions et l'action `switch_set` du journal. L'app y
-- retombe seule : sans `admin_health`, Santé se lit dans `admin_overview` (245) ; sans
-- `admin_account_search`, la palette ne cherche plus de compte ; sans `admin_switch_set`, les
-- interrupteurs s'affichent sans bouton.
-- Le journal garde ses lignes `switch_set` déjà écrites : la liste fermée de la 241 revient
-- `not valid` (elle vaut pour toute ligne nouvelle, sans effacer l'historique).
drop function if exists public.admin_switch_set(text, boolean);
drop function if exists public.admin_account_search(text, integer);
drop function if exists public.admin_health();
alter table public.admin_audit_log drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log add constraint admin_audit_log_action_check check (action in (
  'gift_months', 'block', 'unblock', 'view_as_start', 'view_as_stop', 'job_replay', 'account_delete')) not valid;
notify pgrst, 'reload schema';
