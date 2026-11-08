-- =============================================================================
-- 198 — « Mon CV », refonte du 02/11/2026 (demande de Ben relayée par Cowork, brief cv-v3 et
--       son complément) : la Discussion d'une Ligne remplace les formulaires de la Fiche, des
--       Matériaux arrivent depuis Claude (connecteur MCP), le Jury lit aussi le CV de base sans
--       offre, contre les Cibles (le Crible), et ses Corrections gardées s'appliquent au CV de
--       base avec une trace et un retour arrière (la Révision). Rapport : docs/cv-v3/RAPPORT.md.
--       Glossaire : CONTEXT.md (Discussion, Matériau, Fiche, Cibles, Crible, Révision).
--
--   cv_line_message   la Discussion d'une Ligne : ce que dit la personne (clavier ou voix), les
--                     questions de Kairo, et les Matériaux envoyés depuis Claude. Une question
--                     de Kairo n'est jamais une Source ; le reste l'est. Écrit par les RPC (la
--                     personne, Claude) et par le worker (Kairo) ; la personne peut retirer un
--                     message (une Source qu'elle ne veut plus).
--   cv_line_chat      l'état de la Discussion d'une Ligne : le tour en file, et la Fiche que
--                     Kairo a rangée (`fiche`, le worker seul l'écrit). Ce que la personne
--                     écrit elle-même dans sa Fiche reste dans `cv_line.sheet` (165) : jamais
--                     remplacé par ce que Kairo range.
--   cv_chat_send(ligne, texte, voie)          un message ; ouvre (ou reprend) le job `cv_chat`.
--   cv_material_add(ligne, titre, nature, texte)  un Matériau envoyé depuis Claude (MCP).
--   cv_chat_retry(ligne)                      relance un tour qui n'a pas abouti.
--
--   cv_adaptation     + `scope` (« offer » : une offre, comme la 179 ; « base » : le Crible,
--                     sans offre, un par compte), + `targets` (les Cibles copiées par la base au
--                     moment du Crible), + `applied_at`, + `verdicts` et `battle` (le verdict de
--                     chaque Juge en une phrase et l'ordre de bataille : le worker seul).
--   cv_review_request()                       (re)lance le Crible : copie du CV de base et des
--                                             Cibles, job `cv_jury` (même file, même quota).
--   cv_base_revision  la trace d'un Crible appliqué : les Lignes avant / après.
--   cv_base_apply(crible, version)            applique la Version du Crible au CV de base.
--   cv_base_revert(révision)                  revient à l'avant, sans écraser ce que la personne a
--                                             changé depuis sur une Ligne.
--
-- File : job `cv_chat`, un seul ouvert par compte (index de la 018) ; propriétaire →
-- `claude-cli` (son abonnement), tout autre compte → `sdk` (quota « tours de Discussion »,
-- plafonds vérifiés par le worker AVANT l'appel). Vercel n'appelle aucun modèle.
--
-- Suppose : tenancy (030-036), 071 (limites), 018 (index des jobs ouverts), 090 (profil), 140 et
-- 170 (paywall), 165 (cv_line), 175 (company_target), 179 (cv_adaptation).
-- ADDITIVE : aucune table, colonne ni donnée existante n'est retirée ; `opportunity_id` de
-- cv_adaptation accepte NULL pour le seul Crible (une contrainte le garde pour une offre) ;
-- `cv_chat` s'AJOUTE aux types de `llm_job` (lus dans la contrainte en place). Les tables de la 165
-- (cv_line.sheet, cv_interview, cv_answer) ne bougent pas : l'app relit l'ancienne Fiche dans la
-- nouvelle. Ré-exécutable. Sans elle, la page « Mon CV » garde son ancienne fiche (l'app le
-- détecte) et le copilote ne change pas.
-- Retour arrière : supabase/rollback/198_cv_discussion_down.sql.
-- =============================================================================

-- --- la Discussion d'une Ligne ----------------------------------------------------------------

create table if not exists public.cv_line_message (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  line_id     uuid not null,
  -- person : la personne ; kairo : une question ou une relance de Kairo (jamais une Source) ;
  -- claude : un Matériau envoyé depuis Claude par le connecteur MCP.
  author      text not null
              constraint cv_line_message_author_check check (author in ('person', 'kairo', 'claude')),
  via         text
              constraint cv_line_message_via_check check (via is null or via in ('keyboard', 'voice', 'mcp')),
  -- La nature d'un Matériau (un message de la personne ou de Kairo n'en a pas).
  kind        text
              constraint cv_line_message_kind_check
              check (kind is null or kind in ('text', 'notes', 'repo', 'document', 'conversation')),
  title       text
              constraint cv_line_message_title_check check (title is null or char_length(title) <= 200),
  body        text not null
              constraint cv_line_message_body_check check (char_length(btrim(body)) between 1 and 20000),
  created_at  timestamptz not null default now(),
  constraint cv_line_message_line foreign key (line_id, user_id)
    references public.cv_line (id, user_id) on delete cascade
);

create index if not exists cv_line_message_line on public.cv_line_message (user_id, line_id, created_at);

comment on table public.cv_line_message is
  'Mon CV : la Discussion d''une Ligne (la personne, Kairo, les Matériaux envoyés depuis Claude).';

-- 400 messages par Ligne : une Discussion qui va au-delà n'aide plus à préparer une ligne.
create or replace function public.cv_line_message_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.cv_line_message where line_id = new.line_id) >= 400 then
    raise exception 'cv_line_message_cap: 400 messages au plus par ligne' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.cv_line_message_cap() from public, anon, authenticated;

drop trigger if exists cv_line_message_cap on public.cv_line_message;
create trigger cv_line_message_cap before insert on public.cv_line_message
  for each row execute function public.cv_line_message_cap();

alter table public.cv_line_message enable row level security;
drop policy if exists cv_line_message_own on public.cv_line_message;
create policy cv_line_message_own on public.cv_line_message for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- La personne lit sa Discussion et peut en retirer un message ; elle n'écrit que par les RPC
-- (jamais au nom de Kairo ou de Claude). Le worker lit tout et n'ajoute que ses questions.
revoke all on public.cv_line_message from public, anon, authenticated, service_role;
grant select, delete on public.cv_line_message to authenticated;
grant select, insert on public.cv_line_message to service_role;

create table if not exists public.cv_line_chat (
  line_id       uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- La Fiche que Kairo a rangée à partir des Sources : chaque fait cite la sienne.
  fiche         jsonb not null default '{}'::jsonb
                constraint cv_line_chat_fiche_check
                check (jsonb_typeof(fiche) = 'object' and octet_length(fiche::text) <= 100000),
  fiche_at      timestamptz,
  model         text
                constraint cv_line_chat_model_check check (model is null or char_length(model) <= 80),
  status        text
                constraint cv_line_chat_status_check
                check (status is null or status in ('queued', 'done', 'quota', 'cap', 'closed', 'error')),
  requested_at  timestamptz,
  answered_at   timestamptz,
  retry_at      timestamptz,
  updated_at    timestamptz not null default now(),
  constraint cv_line_chat_line foreign key (line_id, user_id)
    references public.cv_line (id, user_id) on delete cascade
);

create index if not exists cv_line_chat_waiting on public.cv_line_chat (user_id) where status = 'queued';

comment on table public.cv_line_chat is
  'Mon CV : état de la Discussion d''une Ligne et Fiche rangée par Kairo (le worker seul l''écrit).';

drop trigger if exists cv_line_chat_touch on public.cv_line_chat;
create trigger cv_line_chat_touch before update on public.cv_line_chat
  for each row execute function public.touch_updated_at();

alter table public.cv_line_chat enable row level security;
drop policy if exists cv_line_chat_own on public.cv_line_chat;
create policy cv_line_chat_own on public.cv_line_chat for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.cv_line_chat from public, anon, authenticated, service_role;
grant select on public.cv_line_chat to authenticated;
grant select on public.cv_line_chat to service_role;
grant update (fiche, fiche_at, model, status, answered_at, retry_at) on public.cv_line_chat to service_role;

-- --- la file : job `cv_chat` -------------------------------------------------------------------

-- Même lecture que la 177 / 179 : les deux formes que Postgres rend, rien n'est réécrit si la
-- contrainte est illisible ; le type s'AJOUTE à ceux déjà permis.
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
  if not ('cv_chat' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['cv_chat']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('cv_chat', 120, 3600, 'Mon CV : messages de la Discussion d''une ligne (et relances)'),
  ('cv_material', 60, 3600, 'Mon CV : Matériaux envoyés depuis Claude (connecteur MCP)')
on conflict (scope) do nothing;

-- Ouvre (ou reprend) le job `cv_chat` du compte : il passe sur toutes ses Discussions en file.
create or replace function public.cv_chat_enqueue(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from public.llm_job
   where user_id = p_user and kind = 'cv_chat' and status in ('queued', 'waiting', 'running')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  begin
    insert into public.llm_job (user_id, kind, backend, payload)
    values (p_user, 'cv_chat',
            case when p_user = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
            '{}'::jsonb)
    returning id into v_id;
  exception when unique_violation then
    -- Deux messages au même instant : l'autre a ouvert le job, on le reprend.
    select id into v_id from public.llm_job
     where user_id = p_user and kind = 'cv_chat' and status in ('queued', 'waiting', 'running')
     limit 1;
  end;
  return v_id;
end $$;
revoke all on function public.cv_chat_enqueue(uuid) from public, anon, authenticated;

-- Le tour de la Ligne passe en file (nouvelle demande) et le job du compte s'ouvre.
create or replace function public.cv_chat_queue(p_user uuid, p_line uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cv_line_chat (line_id, user_id, status, requested_at)
  values (p_line, p_user, 'queued', clock_timestamp())
  on conflict (line_id) do update
     set status = 'queued', requested_at = excluded.requested_at, retry_at = null;
  perform public.cv_chat_enqueue(p_user);
end $$;
revoke all on function public.cv_chat_queue(uuid, uuid) from public, anon, authenticated;

-- Les contrôles communs aux RPC de la Discussion : session, abonnement, Ligne du compte.
create or replace function public.cv_chat_guard(p_line uuid, p_scope text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'cv_chat : session requise' using errcode = '42501';
  end if;
  -- Kairo est payant (140) : la RPC passe outre la RLS, la règle `paywall` ne la retiendrait pas.
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_chat:paywall';
  end if;
  if not exists (select 1 from public.cv_line where id = p_line and user_id = v_uid) then
    raise exception 'cv_chat : ligne inconnue' using errcode = '22023', hint = 'cv_chat:line_unknown';
  end if;
  if not (select allowed from public.rate_limit_hit(p_scope)) then
    raise exception 'cv_chat : trop de messages en une heure, réessaie plus tard' using errcode = '54000', hint = 'cv_chat:rate';
  end if;
  return v_uid;
end $$;
revoke all on function public.cv_chat_guard(uuid, text) from public, anon, authenticated;

create or replace function public.cv_chat_send(p_line uuid, p_text text, p_via text default 'keyboard')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_uid  uuid;
  v_id   uuid;
begin
  if char_length(v_text) = 0 then
    raise exception 'cv_chat_send : message vide' using errcode = '22023', hint = 'cv_chat:empty';
  end if;
  if char_length(v_text) > 4000 then
    raise exception 'cv_chat_send : 4 000 caractères au plus' using errcode = '22023', hint = 'cv_chat:too_long';
  end if;
  if coalesce(p_via, '') not in ('keyboard', 'voice') then
    raise exception 'cv_chat_send : voie inconnue' using errcode = '22023', hint = 'cv_chat:via';
  end if;
  v_uid := public.cv_chat_guard(p_line, 'cv_chat');
  insert into public.cv_line_message (user_id, line_id, author, via, body)
  values (v_uid, p_line, 'person', p_via, v_text)
  returning id into v_id;
  perform public.cv_chat_queue(v_uid, p_line);
  return v_id;
end $$;
revoke all on function public.cv_chat_send(uuid, text, text) from public, anon;
grant execute on function public.cv_chat_send(uuid, text, text) to authenticated;

create or replace function public.cv_material_add(p_line uuid, p_title text, p_kind text, p_body text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_body  text := btrim(coalesce(p_body, ''));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_uid   uuid;
  v_id    uuid;
begin
  if char_length(v_body) = 0 then
    raise exception 'cv_material_add : matériau vide' using errcode = '22023', hint = 'cv_chat:empty';
  end if;
  if char_length(v_body) > 20000 then
    raise exception 'cv_material_add : 20 000 caractères au plus' using errcode = '22023', hint = 'cv_chat:too_long';
  end if;
  if coalesce(p_kind, '') not in ('text', 'notes', 'repo', 'document', 'conversation') then
    raise exception 'cv_material_add : nature inconnue' using errcode = '22023', hint = 'cv_chat:kind';
  end if;
  if char_length(coalesce(v_title, '')) > 200 then
    raise exception 'cv_material_add : titre de 200 caractères au plus' using errcode = '22023', hint = 'cv_chat:title';
  end if;
  v_uid := public.cv_chat_guard(p_line, 'cv_material');
  insert into public.cv_line_message (user_id, line_id, author, via, kind, title, body)
  values (v_uid, p_line, 'claude', 'mcp', p_kind, v_title, v_body)
  returning id into v_id;
  -- La Fiche se met à jour avec ce Matériau (un tour de Discussion).
  perform public.cv_chat_queue(v_uid, p_line);
  return v_id;
end $$;
revoke all on function public.cv_material_add(uuid, text, text, text) from public, anon;
grant execute on function public.cv_material_add(uuid, text, text, text) to authenticated;

create or replace function public.cv_chat_retry(p_line uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid;
  v_status text;
begin
  v_uid := public.cv_chat_guard(p_line, 'cv_chat');
  select status into v_status from public.cv_line_chat where line_id = p_line and user_id = v_uid;
  if v_status is null or v_status in ('queued', 'done') then
    raise exception 'cv_chat_retry : rien à relancer' using errcode = '22023', hint = 'cv_chat:nothing';
  end if;
  perform public.cv_chat_queue(v_uid, p_line);
end $$;
revoke all on function public.cv_chat_retry(uuid) from public, anon;
grant execute on function public.cv_chat_retry(uuid) to authenticated;

-- --- le Crible : le Jury sur le CV de base, contre les Cibles --------------------------------------

alter table public.cv_adaptation add column if not exists scope text not null default 'offer';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cv_adaptation_scope_check'
                  and conrelid = 'public.cv_adaptation'::regclass) then
    alter table public.cv_adaptation add constraint cv_adaptation_scope_check check (scope in ('offer', 'base'));
  end if;
end $$;
-- Une Adaptation vise une offre ; seul le Crible n'en a pas.
alter table public.cv_adaptation alter column opportunity_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cv_adaptation_scope_offer'
                  and conrelid = 'public.cv_adaptation'::regclass) then
    alter table public.cv_adaptation add constraint cv_adaptation_scope_offer
      check ((scope = 'offer') = (opportunity_id is not null));
  end if;
end $$;
create unique index if not exists cv_adaptation_one_base on public.cv_adaptation (user_id) where scope = 'base';

alter table public.cv_adaptation add column if not exists targets jsonb not null default '{}'::jsonb;
alter table public.cv_adaptation add column if not exists applied_at timestamptz;
-- Ce que le Jury dit de tout le CV : le verdict de chaque Juge en une phrase, et l'ordre de
-- bataille (les Corrections les plus rentables d'abord). Le worker seul les écrit.
alter table public.cv_adaptation add column if not exists verdicts jsonb not null default '{}'::jsonb;
alter table public.cv_adaptation add column if not exists battle jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cv_adaptation_targets_check'
                  and conrelid = 'public.cv_adaptation'::regclass) then
    alter table public.cv_adaptation add constraint cv_adaptation_targets_check
      check (jsonb_typeof(targets) = 'object' and octet_length(targets::text) <= 20000);
    alter table public.cv_adaptation add constraint cv_adaptation_verdicts_check
      check (jsonb_typeof(verdicts) = 'object' and octet_length(verdicts::text) <= 4000);
    alter table public.cv_adaptation add constraint cv_adaptation_battle_check
      check (jsonb_typeof(battle) = 'array' and octet_length(battle::text) <= 20000);
  end if;
end $$;

-- La personne lit tout (droit de table de la 179) et n'écrit aucune de ces colonnes ; le worker
-- lit le périmètre et les Cibles (jamais l'en-tête) et écrit verdicts et ordre de bataille.
grant select (scope, targets, applied_at, verdicts, battle) on public.cv_adaptation to service_role;
grant update (verdicts, battle) on public.cv_adaptation to service_role;

-- Les Cibles du compte, telles que son profil les dit (intitulé recherché, mots-clés,
-- entreprises rêve puis cible dans son ordre).
create or replace function public.cv_targets_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'headline', coalesce((select p.headline from public.profile p where p.user_id = p_user
                           order by p.created_at limit 1), ''),
    'keywords', coalesce((select to_jsonb(p.keywords) from public.profile p where p.user_id = p_user
                           order by p.created_at limit 1), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(jsonb_build_object('company', t.company, 'tier', t.tier)
                                            order by t.tier, t.position, t.company)
                             from public.company_target t where t.user_id = p_user), '[]'::jsonb));
$$;
revoke all on function public.cv_targets_of(uuid) from public, anon, authenticated;

-- (Re)lancer le Crible : copie du CV de base et des Cibles, Crible remis à zéro, job ouvert. Un
-- seul Crible par compte. Même file, même cadence et même quota que le Jury d'une offre.
create or replace function public.cv_review_request() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_base jsonb;
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'cv_review_request : session requise' using errcode = '42501';
  end if;
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_jury:paywall';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'position', l.position, 'kind', l.kind, 'section', l.section,
           'parent_id', l.parent_id, 'text', l.text) order by l.position, l.created_at), '[]'::jsonb)
    into v_base
    from public.cv_line l
   where l.user_id = v_uid and l.retired_at is null;
  if jsonb_array_length(v_base) = 0 then
    raise exception 'cv_review_request : ton CV de base est vide, enregistre-le dans Mon CV' using errcode = '22023', hint = 'cv_jury:base_empty';
  end if;
  if not (select allowed from public.rate_limit_hit('cv_jury')) then
    raise exception 'cv_review_request : trop de demandes, réessaie plus tard' using errcode = '54000', hint = 'cv_jury:rate';
  end if;

  insert into public.cv_adaptation as a (user_id, scope, opportunity_id, base, base_at, targets, jury_status, jury_requested_at)
  values (v_uid, 'base', null, v_base, now(), public.cv_targets_of(v_uid), 'queued', now())
  on conflict (user_id) where scope = 'base' do update
     set base = excluded.base, base_at = excluded.base_at, targets = excluded.targets,
         jury_status = 'queued', jury_requested_at = excluded.jury_requested_at,
         jury_at = null, jury_model = null, jury_retry_at = null, objections = '[]'::jsonb,
         verdicts = '{}'::jsonb, battle = '[]'::jsonb,
         request_status = null, request_count = 0, request_at = null,
         request_corrections = '[]'::jsonb, decisions = '{}'::jsonb, manual = '[]'::jsonb,
         applied_at = null
  returning a.id into v_id;

  perform public.cv_jury_enqueue(v_uid);
  return v_id;
end $$;
revoke all on function public.cv_review_request() from public, anon;
grant execute on function public.cv_review_request() to authenticated;

-- --- la Révision : le Crible appliqué au CV de base, et le retour arrière ---------------------------

create table if not exists public.cv_base_revision (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  adaptation_id  uuid references public.cv_adaptation(id) on delete set null,
  -- Les Lignes touchées, avant et après : id, position, texte, retirée ou non.
  before         jsonb not null
                 constraint cv_base_revision_before_check
                 check (jsonb_typeof(before) = 'array' and octet_length(before::text) <= 400000),
  after          jsonb not null
                 constraint cv_base_revision_after_check
                 check (jsonb_typeof(after) = 'array' and octet_length(after::text) <= 400000),
  changed        integer not null default 0,
  created_at     timestamptz not null default now(),
  reverted_at    timestamptz
);

create index if not exists cv_base_revision_user on public.cv_base_revision (user_id, created_at desc);

comment on table public.cv_base_revision is
  'Mon CV : trace d''un Crible appliqué au CV de base (lignes avant / après), pour revenir à l''avant.';

alter table public.cv_base_revision enable row level security;
drop policy if exists cv_base_revision_own on public.cv_base_revision;
create policy cv_base_revision_own on public.cv_base_revision for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Lue par la personne ; écrite par les RPC seulement.
revoke all on public.cv_base_revision from public, anon, authenticated, service_role;
grant select on public.cv_base_revision to authenticated;

-- L'état d'une Ligne qu'une Révision retient.
create or replace function public.cv_line_state(l public.cv_line) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'position', l.position, 'text', l.text, 'retired', l.retired_at is not null);
$$;
revoke all on function public.cv_line_state(public.cv_line) from public, anon, authenticated;

-- Appliquer la Version du Crible : `p_lines` = chaque Ligne du CV de base lu par le Crible, avec
-- sa place, son texte, et si elle est retirée. Refusé si le CV de base a changé depuis le Crible
-- (on n'applique pas des Corrections lues sur un autre CV). Une Ligne retirée n'est pas
-- supprimée : sa Fiche et sa Discussion restent (« hors du CV actuel »).
create or replace function public.cv_base_apply(p_adaptation uuid, p_lines jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_base   jsonb;
  v_ids    uuid[];
  v_now    uuid[];
  v_before jsonb;
  v_after  jsonb;
  v_rev    uuid;
  v_changed integer;
  v_applied timestamptz;
begin
  if v_uid is null then
    raise exception 'cv_base_apply : session requise' using errcode = '42501';
  end if;
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_jury:paywall';
  end if;
  select base, applied_at into v_base, v_applied from public.cv_adaptation
   where id = p_adaptation and user_id = v_uid and scope = 'base'
   for update;
  if not found then
    raise exception 'cv_base_apply : crible inconnu' using errcode = '22023', hint = 'cv_review:unknown';
  end if;
  -- Un Crible lu s'applique une fois : pour le rejouer, on défait d'abord son application (un jury
  -- relancé, lu sur le CV d'après, remet `applied_at` à vide et s'applique de nouveau).
  if v_applied is not null then
    raise exception 'cv_base_apply : ce crible est déjà appliqué' using errcode = '22023', hint = 'cv_review:already_applied';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 300 then
    raise exception 'cv_base_apply : de 1 à 300 lignes' using errcode = '22023', hint = 'cv_review:shape';
  end if;
  -- Le CV de base n'a pas changé depuis le Crible : mêmes Lignes, mêmes textes, même ordre.
  if exists (
       (select (b ->> 'id')::uuid, b ->> 'text', (b ->> 'position')::integer from jsonb_array_elements(v_base) b)
       except
       (select l.id, l.text, l.position from public.cv_line l where l.user_id = v_uid and l.retired_at is null))
     or exists (
       (select l.id, l.text, l.position from public.cv_line l where l.user_id = v_uid and l.retired_at is null)
       except
       (select (b ->> 'id')::uuid, b ->> 'text', (b ->> 'position')::integer from jsonb_array_elements(v_base) b)) then
    raise exception 'cv_base_apply : ton CV de base a changé depuis le crible, relance-le' using errcode = '22023', hint = 'cv_review:base_changed';
  end if;
  v_ids := array(select (b ->> 'id')::uuid from jsonb_array_elements(v_base) b order by 1);
  v_now := array(select distinct (x ->> 'id')::uuid from jsonb_array_elements(p_lines) x order by 1);
  if v_ids is distinct from v_now or jsonb_array_length(p_lines) <> cardinality(v_ids) then
    raise exception 'cv_base_apply : la version doit reprendre toutes les lignes du crible' using errcode = '22023', hint = 'cv_review:shape';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x
              where char_length(btrim(coalesce(x ->> 'text', ''))) not between 1 and 2000
                 or coalesce((x ->> 'position')::integer, -1) not between 0 and 999) then
    raise exception 'cv_base_apply : une ligne vide ou mal placée' using errcode = '22023', hint = 'cv_review:shape';
  end if;

  select coalesce(jsonb_agg(public.cv_line_state(l) order by l.position), '[]'::jsonb) into v_before
    from public.cv_line l where l.user_id = v_uid and l.id = any(v_ids);

  update public.cv_line as l
     set text = btrim(x ->> 'text'),
         position = (x ->> 'position')::integer,
         retired_at = case when coalesce((x ->> 'removed')::boolean, false)
                           then coalesce(l.retired_at, now()) else null end
    from jsonb_array_elements(p_lines) as x
   where l.user_id = v_uid and l.id = (x ->> 'id')::uuid
     and (l.text is distinct from btrim(x ->> 'text')
          or l.position is distinct from (x ->> 'position')::integer
          or (l.retired_at is not null) is distinct from coalesce((x ->> 'removed')::boolean, false));

  select coalesce(jsonb_agg(public.cv_line_state(l) order by l.position), '[]'::jsonb) into v_after
    from public.cv_line l where l.user_id = v_uid and l.id = any(v_ids);
  select count(*) into v_changed
    from jsonb_array_elements(v_before) b join jsonb_array_elements(v_after) a on a ->> 'id' = b ->> 'id'
   where a ->> 'text' is distinct from b ->> 'text' or a -> 'retired' is distinct from b -> 'retired'
      or a -> 'position' is distinct from b -> 'position';

  insert into public.cv_base_revision (user_id, adaptation_id, before, after, changed)
  values (v_uid, p_adaptation, v_before, v_after, v_changed)
  returning id into v_rev;
  update public.cv_adaptation set applied_at = now() where id = p_adaptation and user_id = v_uid;
  return v_rev;
end $$;
revoke all on function public.cv_base_apply(uuid, jsonb) from public, anon;
grant execute on function public.cv_base_apply(uuid, jsonb) to authenticated;

-- Revenir à l'avant : chaque Ligne que la Révision a laissée telle quelle depuis reprend son
-- état d'avant ; une Ligne que la personne a changée depuis (ou supprimée) est gardée. Une
-- Révision ne se défait qu'une fois.
create or replace function public.cv_base_revert(p_revision uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_rev      public.cv_base_revision;
  v_restored integer := 0;
  v_kept     integer := 0;
  r          record;
begin
  if v_uid is null then
    raise exception 'cv_base_revert : session requise' using errcode = '42501';
  end if;
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_jury:paywall';
  end if;
  select * into v_rev from public.cv_base_revision where id = p_revision and user_id = v_uid for update;
  if not found then
    raise exception 'cv_base_revert : révision inconnue' using errcode = '22023', hint = 'cv_review:revision_unknown';
  end if;
  if v_rev.reverted_at is not null then
    raise exception 'cv_base_revert : révision déjà défaite' using errcode = '22023', hint = 'cv_review:already_reverted';
  end if;
  for r in
    select b as before, a as after
      from jsonb_array_elements(v_rev.before) b
      join jsonb_array_elements(v_rev.after) a on a ->> 'id' = b ->> 'id'
     where b <> a
  loop
    if exists (select 1 from public.cv_line l
                where l.user_id = v_uid and l.id = (r.after ->> 'id')::uuid
                  and public.cv_line_state(l) = r.after) then
      update public.cv_line
         set text = r.before ->> 'text',
             position = (r.before ->> 'position')::integer,
             retired_at = case when (r.before ->> 'retired')::boolean then coalesce(retired_at, now()) else null end
       where user_id = v_uid and id = (r.before ->> 'id')::uuid;
      v_restored := v_restored + 1;
    else
      v_kept := v_kept + 1;
    end if;
  end loop;
  update public.cv_base_revision set reverted_at = now() where id = p_revision and user_id = v_uid;
  -- Le Crible redevient « à appliquer » (il se rejoue tel quel si rien n'a bougé depuis).
  update public.cv_adaptation set applied_at = null
   where id = v_rev.adaptation_id and user_id = v_uid;
  return jsonb_build_object('restored', v_restored, 'kept', v_kept);
end $$;
revoke all on function public.cv_base_revert(uuid) from public, anon;
grant execute on function public.cv_base_revert(uuid) to authenticated;

-- --- Paywall (140, 170) ----------------------------------------------------------------------------
-- Chaque table d'un compte porte la règle RESTRICTIVE `paywall` (garde-fou `test_paywall_db.py`) ;
-- les RPC `security definer` refusent d'elles-mêmes (plus tôt, avec leur indice), et le déclencheur
-- nommé de la 140 retient leurs écritures pour un compte sans abonnement. Le worker (service_role,
-- sans session) n'est pas concerné.
drop policy if exists paywall on public.cv_line_message;
create policy paywall on public.cv_line_message as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
drop policy if exists paywall on public.cv_line_chat;
create policy paywall on public.cv_line_chat as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
drop policy if exists paywall on public.cv_base_revision;
create policy paywall on public.cv_base_revision as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

drop trigger if exists paywall_guard on public.cv_line_message;
create trigger paywall_guard before insert on public.cv_line_message
  for each row execute function public.kairo_paywall_guard();
drop trigger if exists paywall_guard on public.cv_line_chat;
create trigger paywall_guard before insert or update on public.cv_line_chat
  for each row execute function public.kairo_paywall_guard();
drop trigger if exists paywall_guard on public.cv_base_revision;
create trigger paywall_guard before insert or update on public.cv_base_revision
  for each row execute function public.kairo_paywall_guard();

notify pgrst, 'reload schema';
