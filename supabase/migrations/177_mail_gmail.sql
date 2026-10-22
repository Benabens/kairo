-- =============================================================================
-- 177 — Courrier : « Connecter Gmail » en un clic, pour tous les comptes
--       (décision de Ben du 22/10/2026 : « mets en place le truc parfait, bien pour les users y
--       compris pour moi » ; brief « mail-connect » de Cowork ; docs/MAIL-CONNECT.md).
--
-- Jusqu'ici seule la boîte du propriétaire était lue (son Mac, `mail_sync.py`, jeton local).
-- Désormais chaque compte abonné connecte SA boîte Gmail, en lecture seule, depuis Courrier :
-- l'app fait l'autorisation Google côté serveur (client web d'un projet Google À PART de la
-- connexion à Kairo) et remet ici le jeton de rafraîchissement SCELLÉ (AES-256-GCM, clé
-- `KAIRO_MAIL_TOKEN_KEY` hors de la base, `user_id` en donnée associée : `app/src/lib/sealed.ts`,
-- `scraper/apply/sealed.py`). La base ne voit jamais un jeton en clair ; un compte ne lit jamais
-- le scellé, même le sien (droits par colonne, aucune fonction ne le lui rend) ; le worker le lit
-- pour lire la boîte, puis pour le révoquer quand elle est déconnectée.
--
--   mail_gmail            une boîte connectée par compte : adresse, jeton scellé, rattrapage ;
--   kairo_config.mail_gmail_cap   plafond de comptes (100 : limite de Google, pour toute la vie
--                         du projet, tant que l'application n'est pas vérifiée) ;
--   kairo_config.mail_gmail_granted, mail_gmail_ever   les comptes déjà comptés (ne baisse jamais) ;
--   mail_gmail_slots      (personne) les places : plafond, prises, la sienne ;
--   mail_gmail_save       (personne) enregistre la boîte après l'autorisation (paywall, plafond)
--                         et lance la première lecture avec le rattrapage depuis le 1er juillet ;
--   mail_gmail_forget     (personne) déconnecte : efface la boîte ; jamais refusé, même sans
--                         abonnement ;
--   mail_gmail_revoke     les jetons à révoquer chez Google (boîte déconnectée, remplacée, compte
--                         supprimé), remplie par un déclencheur, vidée par le worker ;
--   mail_gmail_accounts   (worker) les boîtes à lire : comptes qui ont accès (paywall) ;
--   mail_gmail_enqueue    (worker) une lecture (job `mail_gmail`) par boîte, toutes les 15 min ;
--   mail_gmail_progress   (worker) où en est le rattrapage, la dernière erreur.
--
-- Suppose : 140 (paywall), 155 (courrier), 176 (`mail_has_access`). ADDITIVE : une table, une colonne de `kairo_config`,
-- un type de job de plus admis par `llm_job_kind_check`, des fonctions. Rejouable. Sans elle,
-- l'app dit que la connexion n'est pas encore ouverte ; le Mac du propriétaire continue
-- (`mail_sync.py`, gardé en secours).
-- Retour arrière : supabase/rollback/177_mail_gmail_down.sql.
-- =============================================================================

alter table public.kairo_config add column if not exists mail_gmail_cap integer not null default 100;
-- Comptes DISTINCTS qui ont un jour autorisé Gmail. Ne baisse jamais : chez Google, la limite de
-- 100 nouveaux utilisateurs d'une application non vérifiée vaut pour toute la vie du projet et ne
-- se remet pas à zéro (https://support.google.com/cloud/answer/13463817) ; une déconnexion ne
-- rend donc pas de place. Un compte déjà compté se reconnecte toujours.
alter table public.kairo_config add column if not exists mail_gmail_granted integer not null default 0;
alter table public.kairo_config drop constraint if exists kairo_config_mail_gmail_cap_check;
alter table public.kairo_config add constraint kairo_config_mail_gmail_cap_check
  check (mail_gmail_cap between 0 and 100000);

create table if not exists public.mail_gmail (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  -- L'adresse de la boîte (celle de la personne), pour qu'elle sache laquelle est lue.
  address          text constraint mail_gmail_address_check
                   check (address is null or (char_length(address) <= 320 and address ~ '^[^@\s]+@[^@\s]+$')),
  -- Le jeton de rafraîchissement SCELLÉ (format `v1.<nonce>.<chiffré>` de sealed.ts).
  token_sealed     text not null constraint mail_gmail_token_check
                   check (char_length(token_sealed) between 40 and 4096
                          and token_sealed ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$'),
  connected_at     timestamptz not null default now(),
  -- Le rattrapage lancé à la connexion : depuis quel jour, jusqu'où il est allé, quand il a fini.
  backfill_since   date,
  backfill_until   timestamptz,
  backfill_done_at timestamptz,
  -- Ce que le rattrapage a lu et trouvé (des nombres), pour sa progression dans Courrier.
  backfill_read    integer not null default 0 constraint mail_gmail_read_check check (backfill_read >= 0),
  backfill_found   integer not null default 0 constraint mail_gmail_found_check check (backfill_found >= 0),
  -- Les empreintes (sha-256 d'identifiants de messages) déjà lues de la semaine interrompue : à
  -- la reprise, un message lu sans rien garder ne repart pas au modèle. Rien d'autre.
  backfill_seen    text[] not null default '{}' constraint mail_gmail_seen_check
                   check (cardinality(backfill_seen) <= 2000),
  -- La dernière erreur en clair (« autorisation retirée chez Google »…), jamais un contenu.
  error            text constraint mail_gmail_error_check check (error is null or char_length(error) <= 200),
  -- L'autorisation a été retirée ou a expiré chez Google : plus aucune lecture n'est enfilée tant
  -- que la personne ne reconnecte pas.
  reconnect        boolean not null default false,
  updated_at       timestamptz not null default now()
);

-- Les comptes déjà comptés (une ligne par compte, la première autorisation) : jamais lue par un
-- compte, seulement par les fonctions ci-dessous.
create table if not exists public.mail_gmail_ever (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  first_at timestamptz not null default now()
);
alter table public.mail_gmail_ever enable row level security;
revoke all on public.mail_gmail_ever from public, anon, authenticated, service_role;

comment on table public.mail_gmail is
  'Boîte Gmail connectée par compte (lecture seule) : adresse, jeton de rafraîchissement SCELLÉ hors base, rattrapage.';

alter table public.mail_gmail enable row level security;
drop policy if exists mail_gmail_own_read on public.mail_gmail;
create policy mail_gmail_own_read on public.mail_gmail for select to authenticated
  using (user_id = (select auth.uid()));
-- Le verrou du paywall (140), comme toute table d'un compte.
drop policy if exists paywall on public.mail_gmail;
create policy paywall on public.mail_gmail as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.mail_gmail from public, anon, authenticated, service_role;
-- Un compte lit l'état de SA boîte, jamais le jeton (pas même scellé).
grant select (user_id, address, connected_at, backfill_since, backfill_until, backfill_done_at,
              backfill_read, backfill_found, error, reconnect, updated_at) on public.mail_gmail to authenticated;
grant select on public.mail_gmail to service_role;

-- Les jetons à révoquer chez Google : une boîte déconnectée, remplacée par une autre, ou un compte
-- supprimé. Le worker les révoque (il a la clé et le client) puis les efface ; jamais lue par un
-- compte. Sans clé étrangère : un compte supprimé garde le droit de voir son accès retiré.
create table if not exists public.mail_gmail_revoke (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  token_sealed text not null,
  created_at   timestamptz not null default now()
);
alter table public.mail_gmail_revoke enable row level security;
revoke all on public.mail_gmail_revoke from public, anon, authenticated, service_role;
grant select, delete on public.mail_gmail_revoke to service_role;

create or replace function public.mail_gmail_queue_revoke() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.mail_gmail_revoke (user_id, token_sealed) values (old.user_id, old.token_sealed);
  return old;
end $$;
revoke all on function public.mail_gmail_queue_revoke() from public, anon, authenticated, service_role;
drop trigger if exists mail_gmail_revoke on public.mail_gmail;
create trigger mail_gmail_revoke before delete on public.mail_gmail
  for each row execute function public.mail_gmail_queue_revoke();

-- Connexions à Google : 10 par heure et par compte au plus (route /api/mail/google/start).
insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('gmail_connect', 10, 3600, 'Connecter Gmail : autorisations Google demandées (177)')
on conflict (scope) do nothing;

-- -----------------------------------------------------------------------------
-- Le type de job `mail_gmail`, en gardant tous ceux déjà admis (même règle que la 156).
-- -----------------------------------------------------------------------------
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  select coalesce(array_agg(distinct k), '{}') into v_kinds
  from (
    select m[1] as k from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m
    union
    select btrim(x) from regexp_matches(coalesce(v_def, ''), '\{([a-z_,]+)\}') as b,
                         unnest(string_to_array(b[1], ',')) as x
  ) found
  where k ~ '^[a-z_]+$';
  if v_def is not null and cardinality(v_kinds) = 0 then
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  if not ('mail_gmail' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['mail_gmail']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

-- Le 1er juillet de la saison en cours (avant juillet : celui de l'année passée), à Zurich.
create or replace function public.mail_gmail_season_start() returns date
language sql stable
set search_path = ''
as $$
  select case when (now() at time zone 'Europe/Zurich')::date >=
                   make_date(extract(year from now() at time zone 'Europe/Zurich')::int, 7, 1)
              then make_date(extract(year from now() at time zone 'Europe/Zurich')::int, 7, 1)
              else make_date(extract(year from now() at time zone 'Europe/Zurich')::int - 1, 7, 1) end
$$;

-- Le job de lecture d'une boîte, s'il n'y en a pas déjà un en file (interne). Le propriétaire est
-- lu par son abonnement Claude (son Mac), les autres par l'API (worker Railway, quota du plan).
create or replace function public.mail_gmail_job(p_user uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.llm_job j
              where j.user_id = p_user and j.kind = 'mail_gmail'
                and j.status in ('queued', 'waiting', 'running')) then
    return false;
  end if;
  insert into public.llm_job (user_id, kind, backend, payload)
  values (p_user, 'mail_gmail',
          case when p_user = public.kairo_owner_id() then 'claude-cli' else 'sdk' end, '{}'::jsonb);
  return true;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Les places : le plafond, combien de comptes ont déjà autorisé (pour toujours), et si
-- celui-ci en fait partie (il se reconnecte alors toujours).
-- -----------------------------------------------------------------------------
create or replace function public.mail_gmail_slots()
returns table (cap integer, used integer, mine boolean, connected boolean)
language sql stable
security definer
set search_path = ''
as $$
  select (select c.mail_gmail_cap from public.kairo_config c limit 1),
         (select c.mail_gmail_granted from public.kairo_config c limit 1),
         exists (select 1 from public.mail_gmail_ever e where e.user_id = (select auth.uid())),
         -- Connectée, abonnement ou non : sans abonnement, on peut toujours la déconnecter.
         exists (select 1 from public.mail_gmail g where g.user_id = (select auth.uid()))
$$;

-- -----------------------------------------------------------------------------
-- (personne) Enregistre la boîte autorisée : l'adresse et le jeton SCELLÉ par l'app. Paywall ;
-- plafond (une boîte déjà connectée se reconnecte toujours) ; une reconnexion garde le
-- rattrapage déjà fait. Lance la première lecture.
-- -----------------------------------------------------------------------------
create or replace function public.mail_gmail_save(p_address text, p_token_sealed text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cap integer;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Connexion requise.';
  end if;
  if not public.kairo_has_access() then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : abonne-toi pour continuer.';
  end if;
  -- Un verrou : deux connexions simultanées ne passent pas toutes deux sous le plafond.
  perform pg_advisory_xact_lock(hashtextextended('mail_gmail_cap', 177));
  if not exists (select 1 from public.mail_gmail_ever e where e.user_id = v_uid) then
    select c.mail_gmail_cap into v_cap from public.kairo_config c limit 1;
    if (select c.mail_gmail_granted from public.kairo_config c limit 1) >= coalesce(v_cap, 0) then
      -- Un code à lui (`KG001`) : l'app le reconnaît sans lire le message.
      raise exception using errcode = 'KG001',
        message = 'La connexion Gmail est complète pour l''instant : utilise l''adresse de suivi.';
    end if;
    insert into public.mail_gmail_ever (user_id) values (v_uid);
    update public.kairo_config set mail_gmail_granted = mail_gmail_granted + 1;
  end if;
  -- Une AUTRE boîte que celle déjà connectée : son passé reste à lire — rattrapage et curseur de
  -- lecture repartent de zéro. La même boîte : le rattrapage déjà fait est gardé.
  if exists (select 1 from public.mail_gmail g
              where g.user_id = v_uid
                and lower(coalesce(g.address, '')) is distinct from lower(coalesce(btrim(p_address), ''))) then
    delete from public.mail_gmail g where g.user_id = v_uid;
    update public.mail_source s set cursor_at = null, updated_at = now()
     where s.user_id = v_uid and s.channel = 'gmail';
  end if;
  insert into public.mail_gmail (user_id, address, token_sealed, backfill_since)
  values (v_uid, left(nullif(btrim(p_address), ''), 320), p_token_sealed, public.mail_gmail_season_start())
  on conflict (user_id) do update set
    address = excluded.address,
    token_sealed = excluded.token_sealed,
    error = null,
    reconnect = false,
    updated_at = now();
  perform public.mail_gmail_job(v_uid);
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Déconnecter : efface la boîte et ses lectures en file ; le jeton part dans la file
-- de révocation (déclencheur), que le worker révoque chez Google. Rien n'est rendu au navigateur.
-- Le journal du courrier et les candidatures restent. Jamais refusé : retirer l'accès à sa boîte
-- est toujours permis, abonnement ou non. Vrai si une boîte était connectée.
-- -----------------------------------------------------------------------------
create or replace function public.mail_gmail_forget() returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_had boolean;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Connexion requise.';
  end if;
  delete from public.mail_gmail g where g.user_id = v_uid;
  v_had := found;
  delete from public.llm_job j
   where j.user_id = v_uid and j.kind = 'mail_gmail' and j.status in ('queued', 'waiting');
  return v_had;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Les boîtes à lire : celles des comptes qui ont accès. Le jeton scellé ne se lit
-- qu'avec la clé du worker.
-- -----------------------------------------------------------------------------
create or replace function public.mail_gmail_accounts(p_user uuid default null)
returns table (user_id uuid, token_sealed text, connected_at timestamptz, backfill_since date,
               backfill_until timestamptz, backfill_done_at timestamptz, backfill_seen text[])
language sql stable
security definer
set search_path = ''
as $$
  select g.user_id, g.token_sealed, g.connected_at, g.backfill_since, g.backfill_until,
         g.backfill_done_at, g.backfill_seen
  from public.mail_gmail g
  where public.mail_has_access(g.user_id) and not g.reconnect
    and (p_user is null or g.user_id = p_user)
  order by g.connected_at
$$;

-- (worker) Une lecture par boîte à lire, sauf si une attend déjà. Rend le nombre enfilé.
create or replace function public.mail_gmail_enqueue() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  -- Une boucle, pas un `where … and …` : l'accès se vérifie AVANT d'enfiler, toujours.
  for r in select g.user_id from public.mail_gmail g where not g.reconnect order by g.connected_at loop
    if public.mail_has_access(r.user_id) then
      if public.mail_gmail_job(r.user_id) then
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;

-- (worker) Où en est le rattrapage d'une boîte, et la dernière erreur (null : effacée).
create or replace function public.mail_gmail_progress(
  p_user uuid, p_until timestamptz default null, p_done boolean default false,
  p_read integer default 0, p_found integer default 0, p_error text default null,
  p_seen text[] default null, p_reconnect boolean default false
) returns void
language sql volatile
security definer
set search_path = ''
as $$
  update public.mail_gmail g set
    backfill_until = greatest(g.backfill_until, p_until),
    backfill_done_at = case when p_done and g.backfill_done_at is null then now() else g.backfill_done_at end,
    backfill_read = g.backfill_read + greatest(coalesce(p_read, 0), 0),
    backfill_found = g.backfill_found + greatest(coalesce(p_found, 0), 0),
    error = left(nullif(btrim(p_error), ''), 200),
    -- `p_seen` absent (une erreur, un point de reprise) : les empreintes restent.
    backfill_seen = case when p_seen is null then g.backfill_seen else
                      (select coalesce(array_agg(k), '{}') from (
                         select k from unnest(p_seen) k where k ~ '^[0-9a-f]{64}$' limit 2000) x) end,
    reconnect = coalesce(p_reconnect, false),
    updated_at = now()
  where g.user_id = p_user
$$;

revoke all on function public.mail_gmail_season_start() from public, anon;
revoke all on function public.mail_gmail_job(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mail_gmail_slots() from public, anon, service_role;
revoke all on function public.mail_gmail_save(text, text) from public, anon, service_role;
revoke all on function public.mail_gmail_forget() from public, anon, service_role;
revoke all on function public.mail_gmail_accounts(uuid) from public, anon, authenticated;
revoke all on function public.mail_gmail_enqueue() from public, anon, authenticated;
revoke all on function public.mail_gmail_progress(uuid, timestamptz, boolean, integer, integer, text, text[], boolean)
  from public, anon, authenticated;
grant execute on function public.mail_gmail_slots(), public.mail_gmail_save(text, text),
  public.mail_gmail_forget(), public.mail_gmail_season_start() to authenticated;
grant execute on function public.mail_gmail_accounts(uuid),
  public.mail_gmail_enqueue(), public.mail_gmail_season_start(),
  public.mail_gmail_progress(uuid, timestamptz, boolean, integer, integer, text, text[], boolean) to service_role;

notify pgrst, 'reload schema';
