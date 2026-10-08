-- 087 — Appairage de l'extension du copilote (décision de Ben du 09/10 : « connexion depuis l'app »).
--
-- Dans Kairo, où la personne est DÉJÀ connectée, « Connecter l'extension » affiche un code à
-- usage unique ; elle le tape dans le panneau de l'extension, qui l'échange contre SA session
-- Supabase (une vraie session, à elle : la RLS reste la seule gardienne des données).
--
-- Qui fait quoi :
--   * l'app (compte connecté) demande un code : `copilot_pairing_start` ;
--   * la fonction Supabase `copilot-pair` (clé de service — jamais sur Vercel) vérifie le code
--     ici (`copilot_pairing_redeem`), crée la session, la rattache (`copilot_pairing_bind`) ;
--   * l'app liste les extensions connectées et les déconnecte (`copilot_pairing_revoke`).
--
-- Le code : 8 caractères. Les 3 premiers (`selector`) retrouvent la ligne — ils ne sont pas
-- secrets ; les 5 suivants ne sont gardés que hachés (`verifier_hash`, sha256). Cinq minutes,
-- un seul usage, cinq essais faux le tuent : la chance de tomber juste sur un code vivant est
-- bornée à 5 / 32^5 ≈ 1,5 × 10⁻⁷, quel que soit le débit de l'attaquant.
--
-- Additive : une table, six fonctions. Rien de 080-086 n'est touché.

create table if not exists public.copilot_pairing (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  selector      text not null check (selector ~ '^[0-9A-HJKMNP-TV-Z]{3}$'),
  verifier_hash text not null check (verifier_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  attempts      int not null default 0,
  redeemed_at   timestamptz,
  -- La session Supabase de l'extension née de ce code (pour la fermer depuis l'app), et quand
  -- elle lui a été rattachée : c'est seulement alors que l'extension est « connectée ».
  session_id    uuid,
  connected_at  timestamptz,
  revoked_at    timestamptz
);

comment on table public.copilot_pairing is
  'Appairage de l''extension du copilote : codes à usage unique (hachés) et extensions connectées. Aucun jeton ici.';

-- Le début d'un code VIVANT désigne une seule ligne (l'app en tire un autre sur 23505).
create unique index if not exists copilot_pairing_live_selector
  on public.copilot_pairing (selector) where redeemed_at is null and revoked_at is null;
create index if not exists copilot_pairing_user_idx on public.copilot_pairing (user_id, created_at desc);
create index if not exists copilot_pairing_session_idx
  on public.copilot_pairing (session_id) where session_id is not null;

alter table public.copilot_pairing enable row level security;

-- Le compte lit SES lignes, et seulement ce qui s'affiche (ni empreinte, ni début de code, ni
-- session). Aucune écriture directe : tout passe par les fonctions ci-dessous.
revoke all on public.copilot_pairing from public, anon, authenticated;
grant select (id, created_at, expires_at, redeemed_at, connected_at, revoked_at) on public.copilot_pairing to authenticated;
grant all on public.copilot_pairing to service_role;

drop policy if exists copilot_pairing_own on public.copilot_pairing;
create policy copilot_pairing_own on public.copilot_pairing
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------
-- Demander un code (compte connecté). Le code est tiré par l'app ; seule l'empreinte de sa
-- partie secrète arrive ici.
-- ---------------------------------------------------------------------------------------
create or replace function public.copilot_pairing_start(p_selector text, p_verifier_hash text)
returns table (id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_expires timestamptz := now() + interval '5 minutes';
begin
  if v_user is null then
    raise exception 'copilot_pairing : aucun compte connecté' using errcode = '42501';
  end if;
  if p_selector is null or p_selector !~ '^[0-9A-HJKMNP-TV-Z]{3}$'
     or p_verifier_hash is null or p_verifier_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'copilot_pairing : code mal formé' using errcode = '22023';
  end if;
  -- Un code ne se demande que depuis le site : la session d'une extension (même déconnectée)
  -- ne peut pas s'en fabriquer une autre, qui survivrait à sa propre déconnexion.
  if exists (select 1 from public.copilot_pairing p
              where p.session_id::text = lower(auth.jwt() ->> 'session_id')) then
    raise exception 'copilot_pairing : un code se demande depuis Kairo, pas depuis l''extension' using errcode = '42501';
  end if;
  -- Dix codes par heure et par compte : personne n'en demande autant à la main.
  if (select count(*) from public.copilot_pairing p
       where p.user_id = v_user and p.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'copilot_pairing : trop de codes demandés, réessaie plus tard' using errcode = 'P0001';
  end if;
  -- Un seul code vivant par compte : le précédent tombe. Et les codes expirés de tous
  -- libèrent leur début ; ceux jamais utilisés disparaissent au bout d'un jour.
  update public.copilot_pairing p set revoked_at = now()
   where p.redeemed_at is null and p.revoked_at is null
     and (p.user_id = v_user or p.expires_at <= now());
  delete from public.copilot_pairing p
   where p.redeemed_at is null and p.expires_at < now() - interval '1 day';

  insert into public.copilot_pairing (user_id, selector, verifier_hash, expires_at)
  values (v_user, p_selector, p_verifier_hash, v_expires)
  returning copilot_pairing.id into v_id;
  return query select v_id, v_expires;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Échanger un code (clé de service seulement : la fonction qui crée la session). Rend le
-- compte du code, ou RIEN — sans dire pourquoi (inconnu, expiré, usé, faux, trop d'essais).
-- Ne lève jamais d'erreur sur un code faux : l'essai compté doit rester compté.
-- ---------------------------------------------------------------------------------------
create or replace function public.copilot_pairing_redeem(p_selector text, p_verifier_hash text)
returns table (pairing_id uuid, user_id uuid, email text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.copilot_pairing%rowtype;
begin
  select * into v from public.copilot_pairing p
   where p.selector = p_selector and p.redeemed_at is null and p.revoked_at is null
   for update;
  if not found then
    return;
  end if;
  if v.expires_at <= now() or v.attempts >= 5 then
    return;
  end if;
  if p_verifier_hash is distinct from v.verifier_hash then
    update public.copilot_pairing p set attempts = p.attempts + 1 where p.id = v.id;
    return;
  end if;
  update public.copilot_pairing p set redeemed_at = now() where p.id = v.id;
  return query select v.id, v.user_id, u.email::text from auth.users u where u.id = v.user_id;
end;
$$;

-- La session créée pour un code échangé (clé de service) : une fois, jamais sur un code en
-- attente ni révoqué entre-temps. Rend faux quand rien n'a été rattaché — la fonction ferme
-- alors la session au lieu de la rendre (une session sans appairage ne serait pas déconnectable).
drop function if exists public.copilot_pairing_bind(uuid, uuid);
create function public.copilot_pairing_bind(p_pairing_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.copilot_pairing p set session_id = p_session_id, connected_at = now()
   where p.id = p_pairing_id and p.redeemed_at is not null
     and p.session_id is null and p.revoked_at is null;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Déconnecter (compte connecté, SES lignes) : un code en attente meurt ; une extension
-- connectée perd sa session Supabase — ses jetons de rafraîchissement tombent avec elle.
-- ---------------------------------------------------------------------------------------
create or replace function public.copilot_pairing_revoke(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
begin
  update public.copilot_pairing p set revoked_at = now()
   where p.id = p_id and p.user_id = v_user and p.revoked_at is null
   returning p.session_id into v_session;
  if not found then
    return false;
  end if;
  if v_session is not null then
    delete from auth.sessions s where s.id = v_session and s.user_id = v_user;
  end if;
  return true;
end;
$$;

-- « Se déconnecter » dans le panneau : l'extension ferme l'appairage de SA session (celle du jeton présenté).
create or replace function public.copilot_pairing_close()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim text := auth.jwt() ->> 'session_id';
  v_id uuid;
begin
  if v_claim is null or v_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  select p.id into v_id from public.copilot_pairing p
   where p.session_id = v_claim::uuid and p.user_id = auth.uid() and p.revoked_at is null;
  if not found then
    return false;
  end if;
  return public.copilot_pairing_revoke(v_id);
end;
$$;

-- Le jeton présenté est-il celui d'une extension déconnectée ? (Un jeton d'accès vit jusqu'à
-- une heure après la fermeture de sa session : les routes du copilote le refusent tout de suite.)
create or replace function public.copilot_session_revoked()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.copilot_pairing p
     where p.revoked_at is not null
       and p.session_id::text = lower(auth.jwt() ->> 'session_id')
  );
$$;

revoke all on function public.copilot_pairing_start(text, text) from public, anon;
revoke all on function public.copilot_pairing_redeem(text, text) from public, anon, authenticated;
revoke all on function public.copilot_pairing_bind(uuid, uuid) from public, anon, authenticated;
revoke all on function public.copilot_pairing_revoke(uuid) from public, anon;
revoke all on function public.copilot_pairing_close() from public, anon;
revoke all on function public.copilot_session_revoked() from public, anon;
grant execute on function public.copilot_pairing_start(text, text) to authenticated;
grant execute on function public.copilot_pairing_redeem(text, text) to service_role;
grant execute on function public.copilot_pairing_bind(uuid, uuid) to service_role;
grant execute on function public.copilot_pairing_revoke(uuid) to authenticated;
grant execute on function public.copilot_pairing_close() to authenticated;
grant execute on function public.copilot_session_revoked() to authenticated;
