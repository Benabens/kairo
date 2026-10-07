-- 071 — Limites d'abus par compte (lancement public, chantier 5).
--
-- Un compteur à fenêtre fixe par (compte, action), tenu en base : pas de service tiers
-- de plus. Les routes serveur appellent `rate_limit_hit('<action>')` avec la session de
-- l'utilisateur AVANT tout travail coûteux (Gemini, Stripe, file de jobs, dispatch).
--
-- Les plafonds vivent dans `rate_limit_rule`, pas dans l'appel : un compte qui appelle
-- la RPC à la main ne peut ni relever son plafond ni toucher le compteur d'un autre
-- (la clé est `auth.uid()`, jamais un argument). Au pire il consomme son propre budget.
-- Changer un plafond = un `update` de `rate_limit_rule`, sans redéploiement.
--
-- Ce compteur borne la CADENCE (rafales, boucles, scripts). Les QUOTAS par plan
-- (volume mensuel d'IA) restent ceux de `llm_quota` / chantier 2 : les deux se cumulent.
-- Les actions sans session (demande de lien de connexion, inscription) ne passent pas
-- par ici : limites de Supabase Auth + CAPTCHA (docs/ABUSE-LIMITS.md).
--
-- ADDITIVE : deux tables, une fonction. Aucun code actuel n'en dépend.

create table if not exists public.rate_limit_rule (
  scope          text primary key,
  max_hits       integer not null check (max_hits > 0),
  window_seconds integer not null check (window_seconds between 1 and 86400),
  note           text not null default ''
);

create table if not exists public.rate_limit_counter (
  user_id      uuid not null references auth.users (id) on delete cascade,
  scope        text not null references public.rate_limit_rule (scope) on delete cascade,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (user_id, scope)
);

-- RLS activée SANS politique : aucune lecture ni écriture directe par un compte.
-- Tout passe par la fonction ci-dessous (security definer).
alter table public.rate_limit_rule    enable row level security;
alter table public.rate_limit_counter enable row level security;
revoke all on public.rate_limit_rule, public.rate_limit_counter from public, anon, authenticated;
grant all on public.rate_limit_rule, public.rate_limit_counter to service_role;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('capture',          30, 3600, 'Capture du Réseau : un appel Gemini par note'),
  ('scan',              4, 3600, 'Scanner maintenant : dispatch du workflow GitHub (propriétaire)'),
  ('billing_checkout', 10, 3600, 'Ouverture d''une session de paiement Stripe'),
  ('billing_portal',   20, 3600, 'Ouverture du portail client Stripe'),
  ('llm_enqueue',      30, 3600, 'Mise en file d''un job IA (notation, exigences)'),
  ('apply_job',        20, 3600, 'Mise en file d''un essai ou d''un envoi Candidater'),
  ('profile_save',     60, 3600, 'Enregistrement du profil de recherche ou du profil candidat'),
  ('account_export',    3, 86400, 'Export ou suppression du compte')
on conflict (scope) do nothing;

-- Un seul aller-retour, atomique : la ligne du compteur est verrouillée par l'upsert,
-- deux requêtes simultanées ne peuvent pas passer toutes les deux sous le plafond.
create or replace function public.rate_limit_hit(p_scope text)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_rule   public.rate_limit_rule;
  v_now    timestamptz := clock_timestamp();
  v_window timestamptz;
  v_hits   integer;
begin
  if v_user is null then
    raise exception 'rate_limit_hit : session requise' using errcode = '42501';
  end if;
  select * into v_rule from public.rate_limit_rule where scope = p_scope;
  if not found then
    raise exception 'rate_limit_hit : action inconnue « % »', p_scope using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from v_now) / v_rule.window_seconds) * v_rule.window_seconds);

  insert into public.rate_limit_counter as c (user_id, scope, window_start, hits)
  values (v_user, p_scope, v_window, 1)
  on conflict (user_id, scope) do update
    set hits = case when c.window_start = excluded.window_start then c.hits + 1 else 1 end,
        window_start = excluded.window_start
  returning c.hits into v_hits;

  return query select
    v_hits <= v_rule.max_hits,
    greatest(v_rule.max_hits - v_hits, 0),
    case when v_hits <= v_rule.max_hits then 0
         else greatest(ceil(extract(epoch from v_window + make_interval(secs => v_rule.window_seconds) - v_now))::integer, 1)
    end;
end;
$$;

-- `anon` reçoit EXECUTE par les privilèges par défaut de Supabase : le retirer nommément.
revoke all on function public.rate_limit_hit(text) from public, anon;
grant execute on function public.rate_limit_hit(text) to authenticated;

comment on function public.rate_limit_hit(text) is
  'Compte un appel de l''action pour le compte courant ; allowed = faux au-delà du plafond de rate_limit_rule.';
