-- =============================================================================
-- 156 — Adresse de suivi : les comptes sans boîte connectée font suivre leurs messages de
--       recruteurs (décision Q5 de Ben du 07/10/2026 ; docs/adr/0001, docs/MAILSYNC.md § 4).
--
-- Lire une boîte Gmail demande un scope restreint (vérification Google + audit CASA annuel) :
-- les comptes publics n'ouvrent donc pas leur boîte à Kairo. Un filtre de LEUR messagerie fait
-- suivre les seuls messages de recruteurs à une adresse personnelle et secrète
-- (<jeton>@<sous-domaine de réception>) ; Resend les reçoit et appelle le webhook de l'app
-- (signature Svix vérifiée), qui les annonce ici par un jeton partagé — comme la facturation
-- (017) : jamais la clé service-role sur Vercel.
--
-- Ce qui est gardé : l'IDENTIFIANT Resend du message, en file le temps que le worker le lise
-- (il relit le message chez Resend à ce moment-là, puis efface la ligne), et pour la page
-- Réglages le code de confirmation que Gmail envoie quand on ajoute une adresse de transfert.
-- Jamais l'expéditeur, l'objet ni le corps : la lecture et ce qu'elle garde suivent la 155.
--
--   mail_inbound          l'adresse du compte (jeton), son code de confirmation Gmail, son
--                         compteur du jour (200 messages au plus) ;
--   mail_inbound_secret   le jeton partagé avec le webhook (fermé, comme billing_secret) ;
--   mail_inbound_queue    les messages reçus à lire : identifiant Resend et date, rien d'autre ;
--   mail_inbound_address  (personne) son adresse, créée à la première demande ;
--   mail_inbound_rotate   (personne) une nouvelle adresse (l'ancienne ne reçoit plus rien) ;
--   mail_inbound_accept   (webhook, jeton partagé) un message reçu : en file + job de lecture ;
--   mail_inbound_pending  (worker) les messages à lire d'un compte ;
--   mail_inbound_done     (worker) les retire de la file ;
--   mail_inbound_purge    (worker) efface ce qui attend depuis plus de 7 jours.
--
-- Le job de lecture est un `llm_job` de type `mail_classify` (un seul ouvert par compte,
-- index de la 018 ; un message arrivé pendant la lecture le marque « à refaire », comme la
-- 100) : le propriétaire sur son abonnement (claude-cli), les autres sur l'API avec quota
-- (`scoring/plans.py`, « mail_reads_per_month »). La contrainte des types de job est
-- reconstruite en GARDANT les types déjà présents (la 161 de la session agenda fait de même).
--
-- Suppose : 155. ADDITIVE (une valeur de plus admise par `llm_job_kind_check`). Rejouable.
-- Sans elle, l'app tourne : la rubrique « Adresse de suivi » dit qu'elle n'est pas ouverte,
-- le webhook répond 503. Retour arrière : supabase/rollback/156_mail_inbound_down.sql.
-- =============================================================================

create table if not exists public.mail_inbound (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  token        text not null unique constraint mail_inbound_token_check check (token ~ '^[a-z0-9]{32}$'),
  -- Le code que Gmail envoie à l'adresse quand la personne l'ajoute comme adresse de transfert.
  confirm_code text constraint mail_inbound_confirm_check check (confirm_code is null or confirm_code ~ '^[0-9]{6,12}$'),
  confirm_at   timestamptz,
  day          date,
  day_count    integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.mail_inbound is
  'Adresse de suivi d''un compte (jeton secret) et le code de confirmation de transfert Gmail.';

create table if not exists public.mail_inbound_secret (
  value      text primary key,
  created_at timestamptz not null default now()
);

create table if not exists public.mail_inbound_queue (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  resend_id   text not null constraint mail_inbound_queue_id_check check (resend_id ~ '^[A-Za-z0-9-]{4,64}$'),
  received_at timestamptz not null,
  created_at  timestamptz not null default now(),
  constraint mail_inbound_queue_once unique (user_id, resend_id)
);
create index if not exists mail_inbound_queue_user_idx on public.mail_inbound_queue (user_id, created_at);

alter table public.mail_inbound enable row level security;
alter table public.mail_inbound_secret enable row level security;
alter table public.mail_inbound_queue enable row level security;
drop policy if exists mail_inbound_own_read on public.mail_inbound;
create policy mail_inbound_own_read on public.mail_inbound for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.mail_inbound, public.mail_inbound_secret, public.mail_inbound_queue
  from public, anon, authenticated, service_role;
grant select on public.mail_inbound to authenticated;

-- -----------------------------------------------------------------------------
-- Le type de job `mail_classify`, en gardant tous ceux déjà admis.
-- -----------------------------------------------------------------------------
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  -- Les deux formes que Postgres peut rendre : ARRAY['a'::text, …] ou '{a,b}'::text[].
  select coalesce(array_agg(distinct k), '{}') into v_kinds
  from (
    select m[1] as k from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m
    union
    select btrim(x) from regexp_matches(coalesce(v_def, ''), '\{([a-z_,]+)\}') as b,
                         unnest(string_to_array(b[1], ',')) as x
  ) found
  where k ~ '^[a-z_]+$';
  if v_def is not null and cardinality(v_kinds) = 0 then
    -- Une forme que l'on ne sait pas relire : on s'arrête plutôt que d'effacer les types admis.
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  if not ('mail_classify' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['mail_classify']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    -- Écrite en ARRAY['a', …] : la forme que relisent les migrations suivantes.
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Son adresse : créée à la première demande, la même ensuite. Le jeton : 128 bits
-- tirés de deux gen_random_uuid() (générateur cryptographique de Postgres) passés par sha-256.
-- -----------------------------------------------------------------------------
create or replace function public.mail_inbound_address() returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_token text;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session sans compte.';
  end if;
  insert into public.mail_inbound (user_id, token)
  values (v_uid, left(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 32))
  on conflict (user_id) do nothing;
  select i.token into v_token from public.mail_inbound i where i.user_id = v_uid;
  return v_token;
end $$;

-- (personne) Une nouvelle adresse : l'ancienne ne reçoit plus rien.
create or replace function public.mail_inbound_rotate() returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_token text := left(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 32);
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session sans compte.';
  end if;
  insert into public.mail_inbound (user_id, token) values (v_uid, v_token)
  on conflict (user_id) do update
     set token = excluded.token, confirm_code = null, confirm_at = null, updated_at = now();
  return v_token;
end $$;

-- -----------------------------------------------------------------------------
-- (webhook) Un message reçu par Resend. Rend 'queued', 'confirmation', 'unknown' ou 'over'.
-- -----------------------------------------------------------------------------
create or replace function public.mail_inbound_accept(
  p_secret text, p_to text[], p_resend_id text, p_received_at timestamptz,
  p_from text default null, p_subject text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.mail_inbound;
  v_code text;
  v_job  uuid;
begin
  if p_secret is null or not exists (select 1 from public.mail_inbound_secret s where s.value = p_secret) then
    raise exception using errcode = '42501', message = 'Réception refusée.';
  end if;
  -- L'adresse : la partie locale d'un destinataire (le sous-domaine est celui de Resend).
  select i.* into v_row from public.mail_inbound i
   where i.token in (select lower(split_part(t, '@', 1)) from unnest(coalesce(p_to, '{}')) t)
   limit 1
   for update;
  if not found then
    return 'unknown';
  end if;

  -- Gmail vérifie une adresse de transfert en lui envoyant un code : la personne le lit dans
  -- Réglages. Rien d'autre de ce message n'est gardé, et il n'est pas lu par le modèle.
  if lower(coalesce(p_from, '')) like '%forwarding-noreply@google.com%' then
    v_code := (regexp_match(coalesce(p_subject, ''), '\(\s*(?:#|n°|nº|no\.?)\s*([0-9]{6,12})\s*\)'))[1];
    if v_code is not null then
      update public.mail_inbound set confirm_code = v_code, confirm_at = now(), updated_at = now()
       where user_id = v_row.user_id;
      return 'confirmation';
    end if;
  end if;

  if v_row.day is distinct from current_date then
    v_row.day := current_date;
    v_row.day_count := 0;
  end if;
  if v_row.day_count >= 200 then
    return 'over';
  end if;
  update public.mail_inbound set day = v_row.day, day_count = v_row.day_count + 1, updated_at = now()
   where user_id = v_row.user_id;

  if p_resend_id is null or p_resend_id !~ '^[A-Za-z0-9-]{4,64}$' then
    raise exception using errcode = '22023', message = 'Identifiant de message invalide.';
  end if;
  insert into public.mail_inbound_queue (user_id, resend_id, received_at)
  values (v_row.user_id, p_resend_id, coalesce(p_received_at, now()))
  on conflict (user_id, resend_id) do nothing;

  -- Un seul job de lecture ouvert par compte ; s'il lit déjà, il repassera (payload.again).
  insert into public.llm_job (user_id, kind, backend, status, payload)
  values (v_row.user_id, 'mail_classify',
          case when v_row.user_id = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
          'queued', jsonb_build_object('reason', 'mail_inbound'))
  on conflict (user_id, kind) where status in ('queued', 'waiting', 'running') do nothing
  returning id into v_job;
  if v_job is null then
    update public.llm_job j set payload = j.payload || '{"again": true}'::jsonb
     where j.user_id = v_row.user_id and j.kind = 'mail_classify' and j.status = 'running';
  end if;
  return 'queued';
end $$;

-- -----------------------------------------------------------------------------
-- (worker) La file d'un compte, puis son effacement ; le ménage des messages oubliés.
-- -----------------------------------------------------------------------------
create or replace function public.mail_inbound_pending(p_user uuid, p_limit integer default 40)
returns table (resend_id text, received_at timestamptz)
language sql stable
security definer
set search_path = ''
as $$
  select q.resend_id, q.received_at from public.mail_inbound_queue q
   where q.user_id = p_user
   order by q.received_at, q.created_at
   limit greatest(1, least(p_limit, 200))
$$;

create or replace function public.mail_inbound_done(p_user uuid, p_ids text[]) returns integer
language sql volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.mail_inbound_queue q
     where q.user_id = p_user and q.resend_id = any (coalesce(p_ids, '{}'))
    returning 1
  )
  select count(*)::integer from gone
$$;

create or replace function public.mail_inbound_purge(p_days integer default 7) returns integer
language sql volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.mail_inbound_queue q
     where q.created_at < now() - make_interval(days => greatest(p_days, 1))
    returning 1
  )
  select count(*)::integer from gone
$$;

revoke all on function public.mail_inbound_address(), public.mail_inbound_rotate()
  from public, anon, service_role;
grant execute on function public.mail_inbound_address(), public.mail_inbound_rotate() to authenticated;
-- Le webhook appelle avec la clé anon ET le jeton partagé (vérifié en tête de fonction).
revoke all on function public.mail_inbound_accept(text, text[], text, timestamptz, text, text) from public;
grant execute on function public.mail_inbound_accept(text, text[], text, timestamptz, text, text) to anon, service_role;
revoke all on function public.mail_inbound_pending(uuid, integer), public.mail_inbound_done(uuid, text[]),
  public.mail_inbound_purge(integer) from public, anon, authenticated;
grant execute on function public.mail_inbound_pending(uuid, integer), public.mail_inbound_done(uuid, text[]),
  public.mail_inbound_purge(integer) to service_role;

notify pgrst, 'reload schema';
