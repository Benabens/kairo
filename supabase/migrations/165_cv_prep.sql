-- =============================================================================
-- 165 — « Mon CV » : préparer chaque ligne de son CV pour les entretiens (20/10/2026,
--       demande de Ben relayée par Cowork). Rapport : docs/cvprep/RAPPORT.md.
--
-- Trois tables par compte, une RPC, un type de job :
--
--   cv_line       le Découpage du CV : une ligne par formation, expérience, puce, projet,
--                 ligne de compétences ou activité. L'en-tête (nom, coordonnées) n'est
--                 jamais enregistré. Chaque ligne porte sa Fiche :
--                   `sheet`     ce que la PERSONNE a écrit ou repris (notes, histoire,
--                               chiffres, liens, questions, réponses…) — elle seule l'écrit ;
--                   `proposal`  ce que le MODÈLE propose, déjà ancré (chaque nombre vient
--                               du CV ou d'une saisie, chaque fait cite sa source) — le
--                               worker seul l'écrit, sans jamais toucher `text` ni `sheet`.
--                 L'écran affiche les deux fusionnés : le texte de la personne n'est
--                 jamais remplacé par une proposition (app/src/lib/cv/sheet.ts).
--                 `retired_at` : la ligne n'est plus dans le CV actuel mais sa Fiche est
--                 gardée tant que la personne ne la supprime pas.
--   cv_interview  la Préparation d'un entretien, une par candidature du compte : lignes
--                 épinglées ou écartées, questions ajoutées, essais de l'Entraînement.
--   cv_answer     les réponses que la personne prépare aux questions communes (« Parle-moi
--                 de toi »), une par question et par compte, reprises d'un entretien à l'autre.
--
--   cv_sheet_request(lignes)  marque des lignes « à proposer » et ouvre (ou réutilise) le
--                 job `cv_sheet` du compte : un seul ouvert par compte (index de la 018),
--                 qui vide la file de ses lignes. Propriétaire → `claude-cli` (son
--                 abonnement), tout autre compte → `sdk` (quota et plafond vérifiés par le
--                 worker AVANT chaque appel). La cadence est bornée ici (`rate_limit_hit`).
--
-- Le CV (le PDF) n'entre jamais en base ni dans un prompt : le navigateur le lit, la
-- personne corrige le découpage, seules les lignes sont enregistrées et lues par le worker.
--
-- Suppose : tenancy (030-036), 071 (limites), 018 (index des jobs ouverts), 115 (llm_job).
-- ADDITIVE : rien d'existant n'est retiré ; le type `cv_sheet` s'AJOUTE aux types de
-- `llm_job` déjà permis (lus dans la contrainte en place, pour ne rien retirer de ce qu'une
-- autre migration aurait ajouté). Ré-exécutable. Le code en prod n'utilise aucune de ces
-- tables : sans elles, la page « Mon CV » dit que la fonction n'est pas encore ouverte.
-- Retour arrière : supabase/rollback/165_cv_prep_down.sql.
-- =============================================================================

-- --- les lignes du CV ------------------------------------------------------------------

create table if not exists public.cv_line (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  position          integer not null
                    constraint cv_line_position_check check (position between 0 and 999),
  kind              text not null
                    constraint cv_line_kind_check
                    check (kind in ('education','experience','bullet','project','skills','activity')),
  section           text
                    constraint cv_line_section_check check (section is null or char_length(section) <= 80),
  parent_id         uuid,
  text              text not null
                    constraint cv_line_text_check check (char_length(btrim(text)) between 1 and 2000),
  retired_at        timestamptz,
  sheet             jsonb not null default '{}'::jsonb
                    constraint cv_line_sheet_check
                    check (jsonb_typeof(sheet) = 'object' and octet_length(sheet::text) <= 100000),
  proposal          jsonb
                    constraint cv_line_proposal_check
                    check (proposal is null or (jsonb_typeof(proposal) = 'object' and octet_length(proposal::text) <= 100000)),
  proposal_at       timestamptz,
  proposal_model    text
                    constraint cv_line_proposal_model_check check (proposal_model is null or char_length(proposal_model) <= 80),
  requested_at      timestamptz,
  proposal_error    text
                    constraint cv_line_proposal_error_check
                    check (proposal_error is null or proposal_error in ('quota','cap','closed','error')),
  proposal_retry_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Une puce ne se range que sous une ligne du même compte.
  constraint cv_line_id_user unique (id, user_id)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cv_line_parent' and conrelid = 'public.cv_line'::regclass) then
    alter table public.cv_line add constraint cv_line_parent
      foreign key (parent_id, user_id) references public.cv_line (id, user_id)
      on delete set null (parent_id);
  end if;
end $$;

create index if not exists cv_line_user_position on public.cv_line (user_id, position);
create index if not exists cv_line_requested on public.cv_line (user_id, requested_at) where requested_at is not null;

comment on table public.cv_line is
  'Mon CV : les lignes du CV d''un compte et leur fiche de préparation (sheet = la personne, proposal = le modèle).';

-- 300 lignes par compte : un CV d''une ou deux pages en compte moins de 80.
create or replace function public.cv_line_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.cv_line where user_id = new.user_id) >= 300 then
    raise exception 'cv_line_cap: 300 lignes au plus par compte' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists cv_line_cap on public.cv_line;
create trigger cv_line_cap before insert on public.cv_line for each row execute function public.cv_line_cap();

create or replace function public.cv_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists cv_line_touch on public.cv_line;
create trigger cv_line_touch before update on public.cv_line for each row execute function public.cv_touch();

alter table public.cv_line enable row level security;
drop policy if exists cv_line_own on public.cv_line;
create policy cv_line_own on public.cv_line for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- La personne écrit son découpage et sa fiche ; jamais une proposition ni l'état de la file.
-- Le worker lit tout et n'écrit que la proposition et l'état de la file.
revoke all on public.cv_line from public, anon, authenticated, service_role;
grant select, delete on public.cv_line to authenticated;
grant insert (id, position, kind, section, parent_id, text, retired_at, sheet) on public.cv_line to authenticated;
grant update (position, kind, section, parent_id, text, retired_at, sheet) on public.cv_line to authenticated;
grant select on public.cv_line to service_role;
grant update (proposal, proposal_at, proposal_model, requested_at, proposal_error, proposal_retry_at)
  on public.cv_line to service_role;

-- Enregistrer un Découpage d'un seul coup (la page « Mon CV », après correction) : les lignes
-- dans l'ordre (nouvelles d'abord insérées, puis toutes mises à leur place), celles à retirer
-- (elles ont une Fiche : gardées, marquées hors du CV actuel) et celles à supprimer. Sous les
-- droits et la RLS de l'appelant : on ne touche jamais qu'à ses propres lignes. Le plan vient
-- de l'app (app/src/lib/cv/plan.ts, testé) ; la base garde les formes et le plafond.
create or replace function public.cv_split_save(p_lines jsonb, p_retire uuid[], p_remove uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'cv_split_save : session requise' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 300 then
    raise exception 'cv_split_save : de 0 à 300 lignes' using errcode = '22023';
  end if;
  delete from public.cv_line where id = any(coalesce(p_remove, '{}'));
  update public.cv_line set retired_at = now()
   where id = any(coalesce(p_retire, '{}')) and retired_at is null;
  insert into public.cv_line (id, position, kind, section, text)
  select (x ->> 'id')::uuid, (x ->> 'position')::integer, x ->> 'kind', nullif(x ->> 'section', ''), x ->> 'text'
    from jsonb_array_elements(p_lines) as x
   where coalesce((x ->> 'new')::boolean, false);
  update public.cv_line as l
     set position = (x ->> 'position')::integer,
         kind = x ->> 'kind',
         section = nullif(x ->> 'section', ''),
         text = x ->> 'text',
         parent_id = nullif(x ->> 'parent_id', '')::uuid,
         retired_at = null
    from jsonb_array_elements(p_lines) as x
   where l.id = (x ->> 'id')::uuid;
end
$$;
revoke all on function public.cv_split_save(jsonb, uuid[], uuid[]) from public, anon;
grant execute on function public.cv_split_save(jsonb, uuid[], uuid[]) to authenticated;

-- --- la préparation d'un entretien ----------------------------------------------------

create table if not exists public.cv_interview (
  application_id uuid primary key references public.application(id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pinned         uuid[] not null default '{}'
                 constraint cv_interview_pinned_check check (cardinality(pinned) <= 40),
  hidden         uuid[] not null default '{}'
                 constraint cv_interview_hidden_check check (cardinality(hidden) <= 300),
  questions      jsonb not null default '[]'::jsonb
                 constraint cv_interview_questions_check
                 check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 60
                        and octet_length(questions::text) <= 60000),
  practice       jsonb not null default '[]'::jsonb
                 constraint cv_interview_practice_check
                 check (jsonb_typeof(practice) = 'array' and jsonb_array_length(practice) <= 200
                        and octet_length(practice::text) <= 200000),
  updated_at     timestamptz not null default now()
);

comment on table public.cv_interview is
  'Mon CV : préparation d''un entretien pour une candidature du compte (lignes choisies, questions, entraînement).';

drop trigger if exists cv_interview_touch on public.cv_interview;
create trigger cv_interview_touch before update on public.cv_interview for each row execute function public.cv_touch();

alter table public.cv_interview enable row level security;
drop policy if exists cv_interview_own on public.cv_interview;
create policy cv_interview_own on public.cv_interview for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- La clé étrangère ne voit pas la RLS : sans cette règle, un compte pourrait poser une
-- préparation sur la candidature d'un autre (et lui prendre sa place).
drop policy if exists cv_interview_own_application on public.cv_interview;
create policy cv_interview_own_application on public.cv_interview as restrictive for all to authenticated
  using (true)
  with check (exists (
    select 1 from public.application a
     where a.id = application_id and a.user_id = (select auth.uid())));

revoke all on public.cv_interview from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.cv_interview to authenticated;

-- --- les réponses préparées aux questions communes ------------------------------------

create table if not exists public.cv_answer (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question_key text not null
               constraint cv_answer_key_check check (question_key ~ '^[a-z0-9][a-z0-9_.-]{0,79}$'),
  answer       text not null
               constraint cv_answer_text_check check (char_length(answer) between 1 and 6000),
  updated_at   timestamptz not null default now(),
  primary key (user_id, question_key)
);

comment on table public.cv_answer is
  'Mon CV : réponse préparée par la personne à une question commune d''entretien, gardée d''un entretien à l''autre.';

create or replace function public.cv_answer_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.cv_answer where user_id = new.user_id) >= 500 then
    raise exception 'cv_answer_cap: 500 réponses au plus par compte' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists cv_answer_cap on public.cv_answer;
create trigger cv_answer_cap before insert on public.cv_answer for each row execute function public.cv_answer_cap();
drop trigger if exists cv_answer_touch on public.cv_answer;
create trigger cv_answer_touch before update on public.cv_answer for each row execute function public.cv_touch();

alter table public.cv_answer enable row level security;
drop policy if exists cv_answer_own on public.cv_answer;
create policy cv_answer_own on public.cv_answer for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.cv_answer from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.cv_answer to authenticated;

revoke all on function public.cv_line_cap() from public, anon, authenticated;
revoke all on function public.cv_answer_cap() from public, anon, authenticated;
revoke all on function public.cv_touch() from public, anon, authenticated;

-- --- la file : job `cv_sheet` ----------------------------------------------------------

-- Le type s'AJOUTE à ceux que la contrainte permet déjà (une autre migration a pu en ajouter).
do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conname = 'llm_job_kind_check' and conrelid = 'public.llm_job'::regclass;
  select coalesce(array_agg(m[1] order by m[1]), '{}') into v_kinds
    from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m;
  if not 'cv_sheet' = any(v_kinds) then
    v_kinds := v_kinds || 'cv_sheet'::text;
  end if;
  alter table public.llm_job drop constraint if exists llm_job_kind_check;
  execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind in (%s))',
    (select string_agg(quote_literal(k), ',') from unnest(v_kinds) as k));
end $$;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('cv_sheet', 60, 3600, 'Mon CV : demandes de propositions pour des lignes du CV')
on conflict (scope) do nothing;

create or replace function public.cv_sheet_request(p_line_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_ids   uuid[] := array(select distinct x from unnest(coalesce(p_line_ids, '{}')) as x where x is not null);
  v_found integer;
  v_id    uuid;
begin
  if v_uid is null then
    raise exception 'cv_sheet_request : session requise' using errcode = '42501';
  end if;
  if cardinality(v_ids) = 0 or cardinality(v_ids) > 60 then
    raise exception 'cv_sheet_request : de 1 à 60 lignes à la fois' using errcode = '22023';
  end if;
  select count(*) into v_found from public.cv_line
   where user_id = v_uid and id = any(v_ids) and retired_at is null;
  if v_found <> cardinality(v_ids) then
    raise exception 'cv_sheet_request : ligne inconnue ou retirée du CV' using errcode = '22023';
  end if;
  if not (select allowed from public.rate_limit_hit('cv_sheet')) then
    raise exception 'cv_sheet_request : trop de demandes, réessaie plus tard' using errcode = '54000';
  end if;

  update public.cv_line
     set requested_at = now(), proposal_error = null, proposal_retry_at = null
   where user_id = v_uid and id = any(v_ids);

  -- Un seul job ouvert par compte (index de la 018) : il vide la file de toutes ses lignes.
  select id into v_id from public.llm_job
   where user_id = v_uid and kind = 'cv_sheet' and status in ('queued', 'waiting', 'running')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  begin
    insert into public.llm_job (user_id, kind, backend, payload)
    values (v_uid, 'cv_sheet',
            case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
            '{}'::jsonb)
    returning id into v_id;
  exception when unique_violation then
    -- Deux demandes au même instant : l'autre a ouvert le job, on le reprend.
    select id into v_id from public.llm_job
     where user_id = v_uid and kind = 'cv_sheet' and status in ('queued', 'waiting', 'running')
     limit 1;
  end;
  return v_id;
end
$$;
revoke all on function public.cv_sheet_request(uuid[]) from public, anon;
grant execute on function public.cv_sheet_request(uuid[]) to authenticated;

notify pgrst, 'reload schema';
