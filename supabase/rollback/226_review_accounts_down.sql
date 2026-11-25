-- Retour arrière de la 226 (comptes de relecture). Les lignes posées par review_account_setup
-- (abonnement offert, plafond d'IA, réglage MCP, profil) restent : les retirer d'abord avec
-- review_account_revoke, et le drapeau app_metadata par `scripts/review-account/setup.sh --revoke`.
drop function if exists public.review_account_revoke(uuid);
drop function if exists public.review_account_setup(uuid, integer);
drop function if exists public.review_login_throttle(text[]);
drop table if exists public.review_login_attempt;
