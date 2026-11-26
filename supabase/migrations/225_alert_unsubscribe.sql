-- 225 — Désinscription du résumé du jour en un clic (24/11/2026, e-mails v2, docs/EMAIL.md).
-- L'e-mail porte un lien signé (HMAC `KAIRO_UNSUB_SECRET`, lib/unsubscribe.ts) et les en-têtes
-- `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058) : Gmail et Apple Mail coupent l'e-mail
-- sans connexion. La route `/api/alerts/unsubscribe` vérifie la signature, puis appelle cette
-- fonction avec le jeton serveur du webhook (BILLING_RPC_SECRET, table billing_secret) : Vercel n'a
-- jamais la service-role, et aucun navigateur n'a ce jeton. Elle ne fait qu'ÉTEINDRE
-- `profile.alert_email` du compte signé : jamais l'allumer, jamais rien d'autre.
-- Exception voulue au paywall : pas de `kairo_paywall_guard`. Ne plus recevoir d'e-mail reste
-- possible sans abonnement (le paywall interdit d'écrire, pas de se taire).
-- Additive (une fonction). Retour arrière : supabase/rollback/225_alert_unsubscribe_down.sql.
create or replace function public.kairo_alert_unsubscribe(p_secret text, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_done integer;
begin
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'alert unsubscribe: jeton invalide';
  end if;
  if p_user is null then return false; end if;
  update public.profile set alert_email = false where user_id = p_user and alert_email;
  get diagnostics v_done = row_count;
  return v_done > 0;
end;
$$;

-- Appelée par la route publique sous la clé anon (le jeton serveur fait la garde), jamais par
-- un compte connecté (il a son interrupteur dans Réglages).
revoke all on function public.kairo_alert_unsubscribe(text, uuid) from public, authenticated;
grant execute on function public.kairo_alert_unsubscribe(text, uuid) to anon;

comment on function public.kairo_alert_unsubscribe(text, uuid) is
  'Coupe le résumé du jour (profile.alert_email) d''un compte, depuis le lien signé de l''e-mail. Jeton serveur requis (billing_secret).';
