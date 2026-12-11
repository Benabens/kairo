-- 246 — Administration › Comptes (admin v2, lot 2) : l'argent par compte et la chronologie d'une fiche,
-- lus dans le miroir du webhook (245) plutôt que chez Stripe. Additive : deux RPC en lecture, gardées
-- comme les autres (`kairo_private.admin_guard`, 241) ; aucune table, aucune colonne, aucune écriture.
--
--  1. `admin_accounts_money()` : une ligne par compte compté (ni le propriétaire ni un compte interne)
--     qui a une ligne `subscription` : part mensuelle (`kairo_private.admin_money`, même règle que
--     `admin_overview().money`), offert, paiement refusé, rythme, fin de la gratuité. Lue avec
--     `admin_accounts()` par la liste : le revenu du mois sans appeler Stripe.
--  2. `admin_account_timeline(p_user)` : la ligne `subscription` du compte (rythme, montant, offert,
--     début, fin) et ses mouvements du MRR (50 derniers), pour la chronologie de la fiche.
--
-- Sans cette migration, l'app affiche le revenu « — » et la chronologie sans les mouvements
-- d'abonnement (PGRST202 lu comme « pas encore là ») : aucun code ne casse.

create or replace function public.admin_accounts_money()
returns table (
  user_id uuid, share_cents integer, gifted boolean, payment_failed boolean,
  "interval" text, gift_ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  return query
    select m.user_id, m.share_cents, m.gifted, m.payment_failed, m."interval",
           case when m.gifted then m.gift_ends_at end
      from kairo_private.admin_money(now()) m;
end;
$$;
revoke all on function public.admin_accounts_money() from public, anon;
grant execute on function public.admin_accounts_money() to authenticated;
comment on function public.admin_accounts_money() is
  'Admin › Comptes (246) : part mensuelle, offert, paiement refusé par compte compté, depuis le miroir du webhook. Propriétaire seul (admin_guard).';

create or replace function public.admin_account_timeline(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  return jsonb_build_object(
    'subscription', (
      select jsonb_build_object(
               'status', s.status, 'interval', s."interval", 'amount_cents', s.amount_cents,
               'gift', s.gift, 'started_at', s.started_at, 'ended_at', s.ended_at)
        from public.subscription s
       where s.user_id = p_user),
    'mrr_events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.at, 'movement', e.movement,
                                          'mrr_before', e.mrr_before, 'mrr_after', e.mrr_after)
                       order by e.at desc, e.id desc)
        from (select * from public.subscription_mrr_event x
               where x.account_id = p_user
               order by x.at desc, x.id desc
               limit 50) e), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_account_timeline(uuid) from public, anon;
grant execute on function public.admin_account_timeline(uuid) to authenticated;
comment on function public.admin_account_timeline(uuid) is
  'Admin › fiche d''un compte (246) : ligne d''abonnement et mouvements du MRR (50 derniers). Propriétaire seul (admin_guard).';

notify pgrst, 'reload schema';
