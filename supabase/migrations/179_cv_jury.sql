-- =============================================================================
-- 179 — « Mon CV » adapté à une offre : un Jury de trois Juges lit le CV de base contre
--       l'offre, la personne décide de chaque Correction, puis Kairo compose le PDF adapté
--       que le copilote dépose pour CETTE candidature (21/10/2026, demande de Ben relayée par
--       Cowork). Rapport : docs/cv-jury/RAPPORT.md. Glossaire : CONTEXT.md (Adaptation…).
--
--   cv_adaptation  une par offre et par compte :
--                    `base`        le CV de base COPIÉ par la base au moment du jury (les Lignes
--                                  non retirées de cv_line, sans l'en-tête) — jamais fourni
--                                  par l'écran, jamais une Version adaptée précédente ;
--                    `objections`  ce que le Jury reproche, déjà ancré (le worker seul l'écrit) ;
--                    `request`     la Demande en plus de la personne (par la RPC) et
--                    `request_corrections` ce que l'IA en tire, ancré (le worker seul) ;
--                    `decisions`, `manual`, `header`, `pdf_*`  à la personne seule : ce qu'elle
--                                  garde, écarte ou modifie, ses propres Corrections, l'en-tête
--                                  du PDF (ses coordonnées : jamais lues par le worker), et la
--                                  trace du dernier PDF composé.
--   cv_jury_request(offre)            (re)lance le jury : nouvelle copie du CV de base, tout ce
--                                     qui dépendait de l'ancienne est effacé (l'en-tête reste).
--   cv_jury_request_more(adapt, text) la Demande en plus, deux fois par passe, après un jury lu.
--   bucket `cv-adapted`               le PDF adapté, `<compte>/<adaptation>.pdf`, privé.
--
-- File : job `cv_jury`, un seul ouvert par compte (index de la 018) ; propriétaire →
-- `claude-cli` (son abonnement), tout autre compte → `sdk` (quota « fiches de Mon CV » : une
-- passe du jury = 1, plafonds vérifiés par le worker AVANT l'appel). Hors quota : la personne
-- corrige à la main et compose son PDF quand même (jamais de refus sec, règle du 12/10).
--
-- Suppose : tenancy (030-036), 050 (stockage), 071 (limites), 018 (index des jobs ouverts),
-- 140 et 170 (paywall : `kairo_has_access()`), 165 (cv_line), 177 (forme `kind = any (array[…])`
-- de `llm_job_kind_check`). Numérotée 179 le 26/10 : 175 à 178 sont prises en prod
-- (company_target, courrier). ADDITIVE : rien d'existant n'est retiré ; `cv_jury` s'AJOUTE aux
-- types de `llm_job` déjà permis (lus dans la contrainte en place, refus si elle est illisible).
-- Ré-exécutable. Sans elle, la page « Adapter mon CV à cette offre » dit que la fonction n'est
-- pas encore ouverte et le copilote joint le CV du compte, comme avant.
-- Retour arrière : supabase/rollback/179_cv_jury_down.sql.
-- =============================================================================

create table if not exists public.cv_adaptation (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opportunity_id       uuid not null references public.opportunity(id) on delete cascade,
  base                 jsonb not null default '[]'::jsonb
                       constraint cv_adaptation_base_check
                       check (jsonb_typeof(base) = 'array' and octet_length(base::text) <= 400000),
  base_at              timestamptz,
  jury_status          text
                       constraint cv_adaptation_jury_status_check
                       check (jury_status is null or jury_status in ('queued','done','quota','cap','closed','error')),
  jury_requested_at    timestamptz,
  jury_at              timestamptz,
  jury_model           text
                       constraint cv_adaptation_jury_model_check check (jury_model is null or char_length(jury_model) <= 80),
  jury_retry_at        timestamptz,
  objections           jsonb not null default '[]'::jsonb
                       constraint cv_adaptation_objections_check
                       check (jsonb_typeof(objections) = 'array' and octet_length(objections::text) <= 200000),
  request              text
                       constraint cv_adaptation_request_check check (request is null or char_length(request) <= 2000),
  request_status       text
                       constraint cv_adaptation_request_status_check
                       check (request_status is null or request_status in ('queued','done','quota','cap','closed','error')),
  request_count        integer not null default 0
                       constraint cv_adaptation_request_count_check check (request_count between 0 and 2),
  request_at           timestamptz,
  request_corrections  jsonb not null default '[]'::jsonb
                       constraint cv_adaptation_request_corrections_check
                       check (jsonb_typeof(request_corrections) = 'array' and octet_length(request_corrections::text) <= 100000),
  decisions            jsonb not null default '{}'::jsonb
                       constraint cv_adaptation_decisions_check
                       check (jsonb_typeof(decisions) = 'object' and octet_length(decisions::text) <= 100000),
  manual               jsonb not null default '[]'::jsonb
                       constraint cv_adaptation_manual_check
                       check (jsonb_typeof(manual) = 'array' and octet_length(manual::text) <= 100000),
  header               jsonb not null default '{}'::jsonb
                       constraint cv_adaptation_header_check
                       check (jsonb_typeof(header) = 'object' and octet_length(header::text) <= 4000),
  pdf_at               timestamptz,
  pdf_digest           text
                       constraint cv_adaptation_pdf_digest_check check (pdf_digest is null or pdf_digest ~ '^[a-z0-9]{1,64}$'),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint cv_adaptation_one_per_offer unique (user_id, opportunity_id)
);

create index if not exists cv_adaptation_waiting on public.cv_adaptation (user_id)
  where jury_status = 'queued' or request_status = 'queued';

comment on table public.cv_adaptation is
  'Mon CV adapté à une offre : CV de base copié, objections du Jury (worker), décisions et corrections de la personne, PDF adapté.';

-- La fonction commune de la 018 (pas `cv_touch` de la 165 : le retour arrière de la 165 doit
-- rester possible sans toucher à cette table).
drop trigger if exists cv_adaptation_touch on public.cv_adaptation;
create trigger cv_adaptation_touch before update on public.cv_adaptation
  for each row execute function public.touch_updated_at();

alter table public.cv_adaptation enable row level security;
drop policy if exists cv_adaptation_own on public.cv_adaptation;
create policy cv_adaptation_own on public.cv_adaptation for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- La personne ne crée une Adaptation que par la RPC (le CV de base est copié ici, jamais
-- fourni par l'écran) ; elle écrit ses décisions, ses corrections, l'en-tête et la trace du
-- PDF. Le worker lit tout sauf l'en-tête et n'écrit que le jury et ce qu'il tire de la demande.
revoke all on public.cv_adaptation from public, anon, authenticated, service_role;
grant select, delete on public.cv_adaptation to authenticated;
grant update (decisions, manual, header, pdf_at, pdf_digest) on public.cv_adaptation to authenticated;
grant select (id, user_id, opportunity_id, base, base_at, jury_status, jury_requested_at, jury_at,
              jury_model, jury_retry_at, objections, request, request_status, request_count,
              request_at, request_corrections, decisions, manual, pdf_at, created_at, updated_at)
  on public.cv_adaptation to service_role;
grant update (objections, jury_status, jury_at, jury_model, jury_retry_at,
              request_corrections, request_status, request_at)
  on public.cv_adaptation to service_role;

-- --- la file : job `cv_jury` ----------------------------------------------------------------

-- Même lecture que la 177 : les deux formes que Postgres rend (`kind in ('a','b')` ou
-- `kind = any (array['a', 'b'])`), et rien n'est réécrit si la contrainte est illisible.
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
  if not ('cv_jury' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['cv_jury']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('cv_jury', 20, 3600, 'Mon CV : jury et demandes en plus sur une offre'),
  ('cv_pdf', 30, 3600, 'Mon CV : composer le PDF adapté à une offre (action serveur)')
on conflict (scope) do nothing;

-- Ouvre (ou reprend) le job `cv_jury` du compte : il passe sur toutes ses Adaptations en attente.
create or replace function public.cv_jury_enqueue(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from public.llm_job
   where user_id = p_user and kind = 'cv_jury' and status in ('queued', 'waiting', 'running')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  begin
    insert into public.llm_job (user_id, kind, backend, payload)
    values (p_user, 'cv_jury',
            case when p_user = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
            '{}'::jsonb)
    returning id into v_id;
  exception when unique_violation then
    -- Deux demandes au même instant : l'autre a ouvert le job, on le reprend.
    select id into v_id from public.llm_job
     where user_id = p_user and kind = 'cv_jury' and status in ('queued', 'waiting', 'running')
     limit 1;
  end;
  return v_id;
end $$;
revoke all on function public.cv_jury_enqueue(uuid) from public, anon, authenticated;

-- (Re)lancer le jury sur une offre que le compte voit : copie du CV de base, Adaptation remise
-- à zéro (sauf l'en-tête du PDF et la dernière demande, gardée pour la reprendre), job ouvert.
create or replace function public.cv_jury_request(p_opportunity uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_base jsonb;
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'cv_jury_request : session requise' using errcode = '42501';
  end if;
  -- Kairo est payant (140) : sans abonnement en cours, ni copie du CV ni job (la RPC passe
  -- outre la RLS, la règle `paywall` de la table ne la retiendrait pas).
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_jury:paywall';
  end if;
  -- Même règle de visibilité que la politique de lecture du catalogue (033).
  if not exists (
    select 1 from public.opportunity o
     where o.id = p_opportunity
       and (o.added_by = v_uid or (o.added_by is null and (not o.owner_only or public.kairo_is_owner())))
  ) then
    raise exception 'cv_jury_request : offre inconnue' using errcode = '22023', hint = 'cv_jury:offer_unknown';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'position', l.position, 'kind', l.kind, 'section', l.section,
           'parent_id', l.parent_id, 'text', l.text) order by l.position, l.created_at), '[]'::jsonb)
    into v_base
    from public.cv_line l
   where l.user_id = v_uid and l.retired_at is null;
  if jsonb_array_length(v_base) = 0 then
    raise exception 'cv_jury_request : ton CV de base est vide, enregistre-le dans Mon CV' using errcode = '22023', hint = 'cv_jury:base_empty';
  end if;
  if not (select allowed from public.rate_limit_hit('cv_jury')) then
    raise exception 'cv_jury_request : trop de demandes, réessaie plus tard' using errcode = '54000', hint = 'cv_jury:rate';
  end if;

  insert into public.cv_adaptation as a (user_id, opportunity_id, base, base_at, jury_status, jury_requested_at)
  values (v_uid, p_opportunity, v_base, now(), 'queued', now())
  on conflict (user_id, opportunity_id) do update
     set base = excluded.base, base_at = excluded.base_at,
         jury_status = 'queued', jury_requested_at = excluded.jury_requested_at,
         jury_at = null, jury_model = null, jury_retry_at = null, objections = '[]'::jsonb,
         request_status = null, request_count = 0, request_at = null,
         request_corrections = '[]'::jsonb, decisions = '{}'::jsonb, manual = '[]'::jsonb
  returning a.id into v_id;

  perform public.cv_jury_enqueue(v_uid);
  return v_id;
end $$;
revoke all on function public.cv_jury_request(uuid) from public, anon;
grant execute on function public.cv_jury_request(uuid) to authenticated;

-- La Demande en plus : la personne dit ce qu'elle veut ; l'IA la traduit en Corrections que
-- la personne décide ensuite, comme les autres. Deux par passe du jury : au-delà, on relance.
create or replace function public.cv_jury_request_more(p_adaptation uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_text  text := btrim(coalesce(p_text, ''));
  v_count integer;
  v_jury  text;
begin
  if v_uid is null then
    raise exception 'cv_jury_request_more : session requise' using errcode = '42501';
  end if;
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'cv_jury:paywall';
  end if;
  select request_count, jury_status into v_count, v_jury from public.cv_adaptation
   where id = p_adaptation and user_id = v_uid;
  if not found then
    raise exception 'cv_jury_request_more : adaptation inconnue' using errcode = '22023', hint = 'cv_jury:unknown_adaptation';
  end if;
  if char_length(v_text) = 0 then
    raise exception 'cv_jury_request_more : demande vide' using errcode = '22023', hint = 'cv_jury:empty_request';
  end if;
  if char_length(v_text) > 2000 then
    raise exception 'cv_jury_request_more : 2 000 caractères au plus' using errcode = '22023', hint = 'cv_jury:too_long';
  end if;
  -- La demande appartient à une passe du jury déjà lue (et comptée) : hors quota, pas de jury,
  -- donc pas de demande non plus — la correction à la main et le PDF restent.
  if v_jury is distinct from 'done' then
    raise exception 'cv_jury_request_more : la demande suit un jury lu' using errcode = '22023', hint = 'cv_jury:jury_first';
  end if;
  if v_count >= 2 then
    raise exception 'cv_jury_request_more : deux demandes par passe, relance le jury pour en faire une autre' using errcode = '22023', hint = 'cv_jury:two_per_pass';
  end if;
  if not (select allowed from public.rate_limit_hit('cv_jury')) then
    raise exception 'cv_jury_request_more : trop de demandes, réessaie plus tard' using errcode = '54000', hint = 'cv_jury:rate';
  end if;
  update public.cv_adaptation
     set request = v_text, request_status = 'queued', request_count = v_count + 1
   where id = p_adaptation and user_id = v_uid;
  perform public.cv_jury_enqueue(v_uid);
end $$;
revoke all on function public.cv_jury_request_more(uuid, text) from public, anon;
grant execute on function public.cv_jury_request_more(uuid, text) to authenticated;

-- --- le PDF adapté : stockage privé ---------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cv-adapted', 'cv-adapted', false, 1048576, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Un seul nom par Adaptation, dans le dossier du compte : `<compte>/<adaptation>.pdf`.
drop policy if exists cv_adapted_self_select on storage.objects;
drop policy if exists cv_adapted_self_insert on storage.objects;
drop policy if exists cv_adapted_self_update on storage.objects;
drop policy if exists cv_adapted_self_delete on storage.objects;
create policy cv_adapted_self_select on storage.objects for select to authenticated
  using (bucket_id = 'cv-adapted' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy cv_adapted_self_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'cv-adapted'
              and exists (select 1 from public.cv_adaptation a
                           where a.user_id = (select auth.uid())
                             and objects.name = a.user_id::text || '/' || a.id::text || '.pdf'));
create policy cv_adapted_self_update on storage.objects for update to authenticated
  using (bucket_id = 'cv-adapted' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'cv-adapted'
              and exists (select 1 from public.cv_adaptation a
                           where a.user_id = (select auth.uid())
                             and objects.name = a.user_id::text || '/' || a.id::text || '.pdf'));
create policy cv_adapted_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'cv-adapted' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- --- Paywall (PR #63, migrations 140 et 170) --------------------------------------------------
-- Une table par compte porte la règle RESTRICTIVE `paywall` (garde-fou `test_paywall_db.py`).
drop policy if exists paywall on public.cv_adaptation;
create policy paywall on public.cv_adaptation as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
-- Les deux RPC écrivent en `security definer` (la RLS ne les retient pas) : le garde-fou nommé de
-- la 140 refuse leurs écritures pour un compte sans abonnement — le refus explicite au début de
-- chaque RPC le dit plus tôt, avec son indice, avant de consommer la cadence. Le worker
-- (service_role, sans session) n'est pas concerné.
drop trigger if exists paywall_guard on public.cv_adaptation;
create trigger paywall_guard before insert or update on public.cv_adaptation
  for each row execute function public.kairo_paywall_guard();

notify pgrst, 'reload schema';
