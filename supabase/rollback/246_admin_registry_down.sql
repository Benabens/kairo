-- Retour arrière de 246 (admin › Comptes) : deux RPC en lecture, rien d'autre. L'app y retombe seule
-- (PGRST202 : revenu « — », chronologie sans les mouvements d'abonnement).

drop function if exists public.admin_account_timeline(uuid);
drop function if exists public.admin_accounts_money();

notify pgrst, 'reload schema';
