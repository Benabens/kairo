-- =============================================================================
-- Sentinelle : mise en place en base (Ben, UNE fois : il porte le secret ; docs/SENTINELLE.md § 4, étape 6).
-- À lancer APRÈS la migration 210 et APRÈS le premier passage de la sentinelle (qui crée ses
-- deux comptes en s'inscrivant par /login). Remplacer les trois valeurs entre chevrons.
-- Rejouable : chaque instruction ne fait rien si c'est déjà fait.
-- =============================================================================

-- 1. Le jeton partagé avec la sentinelle (la même valeur que la variable Railway
--    SENTINELLE_RPC_SECRET ; `openssl rand -hex 32`).
insert into public.sentinel_secret (value) values ('<SENTINELLE_RPC_SECRET>') on conflict do nothing;

-- 2. Les deux comptes deviennent internes : hors compteur de lancement, aucun e-mail du jour,
--    et leur budget d'IA passe à 0 $ (déclencheur de la 210). Par identifiant, retrouvé une fois
--    ici depuis l'adresse ; le code ne lit jamais une adresse.
insert into public.kairo_internal_account (user_id, label)
select u.id, v.label
  from (values ('<ADRESSE_LIBRE>', 'sentinelle-libre'), ('<ADRESSE_ABONNE>', 'sentinelle-abonne')) v(email, label)
  join auth.users u on lower(u.email) = lower(v.email)
on conflict (user_id) do nothing;

-- 3. Le compte « abonné » a accès à Kairo SANS Stripe : une ligne `subscription` sans client ni
--    abonnement Stripe (aucun webhook, aucune facture, aucun e-mail), sans fin de période.
insert into public.subscription (user_id, plan, status, current_period_end)
select i.user_id, 'pro', 'active', null
  from public.kairo_internal_account i where i.label = 'sentinelle-abonne'
on conflict (user_id) do update set plan = 'pro', status = 'active', current_period_end = null, updated_at = now()
 where public.subscription.stripe_subscription_id is null;

-- 4. Son accueil est marqué fait EN BASE (finir /bienvenue dans l'app enfilerait une première
--    notation par l'IA : refusée par le budget à 0 $, mais inutile). Profil minimal, aucun e-mail.
insert into public.profile (user_id, headline, onboarded_at, alert_email)
select i.user_id, 'Compte de test de la sentinelle (pas une personne)', now(), false
  from public.kairo_internal_account i
 where i.label = 'sentinelle-abonne'
   and not exists (select 1 from public.profile p where p.user_id = i.user_id);

-- 5. Contrôle : deux comptes internes, budget d'IA à 0, accès du seul abonné.
select i.label,
       q.monthly_usd                         as budget_ia_usd,
       s.plan, s.status, s.stripe_customer_id is null as sans_stripe,
       p.onboarded_at is not null            as accueil_fait
  from public.kairo_internal_account i
  left join public.llm_quota q on q.user_id = i.user_id
  left join public.subscription s on s.user_id = i.user_id
  left join public.profile p on p.user_id = i.user_id
 order by i.label;
