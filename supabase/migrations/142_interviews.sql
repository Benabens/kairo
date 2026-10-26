-- =============================================================================
-- 142 — Entretiens : historique des entretiens et tests passés, par compte (19/10/2026).
--
-- La personne garde ses entretiens (test en ligne, entretien technique, superday…), leurs
-- exercices, ses captures, ses réponses, ses liens, et retravaille chaque exercice dans le
-- mode « S'entraîner » (code exécuté dans SON navigateur ; seuls ses essais sont gardés).
--
--   interview            un entretien : entreprise, poste, type, date, plateforme, langage,
--                        durée, résultat, notes, ce que j'en retiens ; rattaché ou non à une
--                        candidature DU MÊME compte (trigger `interview_application_owner`) ;
--   interview_exercise   ses exercices : consigne, règles, pièges, signature, code fourni,
--                        mes tests ;
--   interview_answer     mes réponses (le code rendu ou retrouvé) ;
--   interview_resource   des liens web (http ou https seulement) ;
--   interview_file       des captures : une ligne par image du bucket PRIVÉ `interview-files`,
--                        au chemin imposé `<compte>/<entretien>/<capture>.<ext>` ; le bucket
--                        n'accepte un objet qu'au chemin d'une ligne du compte ;
--   interview_attempt    les essais de « S'entraîner » (50 derniers par exercice).
--
-- CONFIDENTIALITÉ : tout est au compte seul (RLS `user_id = (select auth.uid())`, clés
-- étrangères composées (parent, compte) : une ligne enfant est toujours du compte de son
-- entretien). Ni visiteur ni worker (service_role) n'y ont accès : l'import d'une base locale
-- passe par une session du compte (app/scripts/import-interviews.mts). Aucun contenu n'est lu
-- par un modèle d'IA ni partagé entre comptes.
--
-- Rejouer un import : clé `import_key` unique par compte ; l'import n'écrit que ce qui manque.
-- Garde-fous d'abus par compte : 500 entretiens, 2 000 exercices, 2 000 réponses, 1 000 liens,
-- 200 captures (× 5 Mo).
--
-- Suppose : tenancy (030-036), application (001). ADDITIVE : rien d'existant n'est touché
-- (une table de plus par objet, un bucket de plus et ses trois politiques). Rejouable.
-- Sans elle, l'app tourne : la page Entretiens dit « pas encore disponibles ».
-- Retour arrière : supabase/rollback/142_interviews_down.sql.
-- =============================================================================

create table if not exists public.interview (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  application_id   uuid references public.application(id) on delete set null,
  company          text not null
                   constraint interview_company_check
                   check (btrim(company) <> '' and char_length(company) <= 200),
  role             text constraint interview_role_check check (role is null or char_length(role) <= 200),
  title            text constraint interview_title_check check (title is null or char_length(title) <= 200),
  kind             text not null default 'technical'
                   constraint interview_kind_check
                   check (kind in ('online_test', 'phone_screen', 'technical', 'behavioral',
                                   'case_study', 'final_round', 'other')),
  held_on          date not null default current_date,
  platform         text constraint interview_platform_check check (platform is null or char_length(platform) <= 120),
  language         text constraint interview_language_check check (language is null or char_length(language) <= 60),
  duration_minutes int  constraint interview_duration_check check (duration_minutes is null or duration_minutes between 1 and 1440),
  outcome          text not null default 'pending'
                   constraint interview_outcome_check
                   check (outcome in ('pending', 'passed', 'rejected', 'no_news', 'cancelled')),
  notes            text constraint interview_notes_check check (notes is null or char_length(notes) <= 20000),
  takeaways        text constraint interview_takeaways_check check (takeaways is null or char_length(takeaways) <= 20000),
  import_key   text constraint interview_import_key_check
               check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint interview_id_user unique (id, user_id),
  constraint interview_import_key unique (user_id, import_key)
);

create index if not exists interview_user_held on public.interview (user_id, held_on desc);
create index if not exists interview_application on public.interview (application_id) where application_id is not null;

-- La candidature rattachée est une candidature du MÊME compte (la clé étrangère seule ne le
-- garantit pas : elle ne voit pas la RLS). Lue sous le jeton de la personne.
create or replace function public.interview_application_owner() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.application_id is not null and not exists (
    select 1 from public.application a where a.id = new.application_id and a.user_id = new.user_id
  ) then
    raise exception 'interview_application_owner : candidature d''un autre compte ou introuvable'
      using errcode = '23503';
  end if;
  return new;
end $$;

drop trigger if exists interview_application_owner on public.interview;
create trigger interview_application_owner before insert or update on public.interview
  for each row execute function public.interview_application_owner();

alter table public.interview enable row level security;
drop policy if exists interview_own on public.interview;
create policy interview_own on public.interview for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview to authenticated;

-- -----------------------------------------------------------------------------
-- Un exercice d'un entretien : sa consigne, ses règles, et ce que le mode « S'entraîner »
-- garde (le code de départ, les tests écrits par la personne, son temps).
-- La clé étrangère composée (entretien, compte) : un exercice est TOUJOURS du compte de son
-- entretien, quel que soit le rôle qui écrit.
-- -----------------------------------------------------------------------------
create table if not exists public.interview_exercise (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  interview_id       uuid not null,
  position           int not null default 0
                     constraint interview_exercise_position_check check (position between 0 and 999),
  title              text not null
                     constraint interview_exercise_title_check
                     check (btrim(title) <> '' and char_length(title) <= 200),
  difficulty         text constraint interview_exercise_difficulty_check
                     check (difficulty is null or difficulty in ('easy', 'medium', 'hard')),
  format             text constraint interview_exercise_format_check check (format is null or char_length(format) <= 80),
  summary            text constraint interview_exercise_summary_check check (summary is null or char_length(summary) <= 1000),
  statement          text constraint interview_exercise_statement_check check (statement is null or char_length(statement) <= 50000),
  rules              text[] not null default '{}'
                     constraint interview_exercise_rules_check
                     check (cardinality(rules) <= 60 and char_length(array_to_string(rules, '')) <= 20000),
  pitfalls           text[] not null default '{}'
                     constraint interview_exercise_pitfalls_check
                     check (cardinality(pitfalls) <= 60 and char_length(array_to_string(pitfalls, '')) <= 20000),
  to_practice        text[] not null default '{}'
                     constraint interview_exercise_to_practice_check
                     check (cardinality(to_practice) <= 60 and char_length(array_to_string(to_practice, '')) <= 20000),
  signature          text constraint interview_exercise_signature_check check (signature is null or char_length(signature) <= 500),
  starter_code       text constraint interview_exercise_starter_check check (starter_code is null or char_length(starter_code) <= 50000),
  oral_prompt        text constraint interview_exercise_oral_check check (oral_prompt is null or char_length(oral_prompt) <= 2000),
  tests              text constraint interview_exercise_tests_check check (tests is null or char_length(tests) <= 50000),
  time_limit_minutes int  constraint interview_exercise_time_check check (time_limit_minutes is null or time_limit_minutes between 1 and 600),
  import_key   text constraint interview_exercise_import_key_check
               check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint interview_exercise_id_user unique (id, user_id),
  constraint interview_exercise_id_interview_user unique (id, interview_id, user_id),
  constraint interview_exercise_interview_fkey foreign key (interview_id, user_id)
    references public.interview (id, user_id) on delete cascade,
  constraint interview_exercise_import_key unique (user_id, import_key)
);

create index if not exists interview_exercise_interview on public.interview_exercise (interview_id, position);
-- Les plafonds comptent les lignes du compte : sans cet index, un balayage de toute la table.
create index if not exists interview_exercise_user on public.interview_exercise (user_id);

alter table public.interview_exercise enable row level security;
drop policy if exists interview_exercise_own on public.interview_exercise;
create policy interview_exercise_own on public.interview_exercise for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview_exercise from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_exercise to authenticated;

-- -----------------------------------------------------------------------------
-- Mes réponses : le code rendu (ou retrouvé) pour un exercice. Pas une preuve de réussite.
-- -----------------------------------------------------------------------------
create table if not exists public.interview_answer (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id  uuid not null,
  label        text constraint interview_answer_label_check check (label is null or char_length(label) <= 200),
  language     text not null default 'python'
               constraint interview_answer_language_check check (char_length(language) between 1 and 40),
  code         text not null
               constraint interview_answer_code_check check (btrim(code) <> '' and char_length(code) <= 100000),
  note         text constraint interview_answer_note_check check (note is null or char_length(note) <= 2000),
  recorded_at  timestamptz,
  import_key   text constraint interview_answer_import_key_check
               check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at   timestamptz not null default now(),
  constraint interview_answer_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade,
  constraint interview_answer_import_key unique (user_id, import_key)
);

create index if not exists interview_answer_exercise on public.interview_answer (exercise_id, created_at);
-- Les plafonds comptent les lignes du compte : sans cet index, un balayage de toute la table.
create index if not exists interview_answer_user on public.interview_answer (user_id);

alter table public.interview_answer enable row level security;
drop policy if exists interview_answer_own on public.interview_answer;
create policy interview_answer_own on public.interview_answer for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview_answer from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_answer to authenticated;

-- -----------------------------------------------------------------------------
-- Ressources : des liens web (http ou https, rien d'autre : jamais `javascript:` ni `data:`),
-- de l'entretien ou d'un de ses exercices.
-- -----------------------------------------------------------------------------
create table if not exists public.interview_resource (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  interview_id uuid not null,
  exercise_id  uuid,
  position     int not null default 0
               constraint interview_resource_position_check check (position between 0 and 999),
  title        text not null
               constraint interview_resource_title_check check (btrim(title) <> '' and char_length(title) <= 200),
  url          text not null
               constraint interview_resource_url_check
               check (url ~ '^https?://[^[:space:]/?#]+[^[:space:]]*$' and char_length(url) <= 2000),
  note         text constraint interview_resource_note_check check (note is null or char_length(note) <= 1000),
  import_key   text constraint interview_resource_import_key_check
               check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at   timestamptz not null default now(),
  constraint interview_resource_interview_fkey foreign key (interview_id, user_id)
    references public.interview (id, user_id) on delete cascade,
  constraint interview_resource_exercise_fkey foreign key (exercise_id, interview_id, user_id)
    references public.interview_exercise (id, interview_id, user_id) on delete cascade,
  constraint interview_resource_import_key unique (user_id, import_key)
);

create index if not exists interview_resource_interview on public.interview_resource (interview_id, position);
-- Les plafonds comptent les lignes du compte : sans cet index, un balayage de toute la table.
create index if not exists interview_resource_user on public.interview_resource (user_id);

alter table public.interview_resource enable row level security;
drop policy if exists interview_resource_own on public.interview_resource;
create policy interview_resource_own on public.interview_resource for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview_resource from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_resource to authenticated;

-- -----------------------------------------------------------------------------
-- Captures : des images dans le bucket PRIVÉ `interview-files`, au chemin imposé
-- `<compte>/<entretien>/<capture>.<jpg|png|webp>`. La ligne d'abord, l'objet ensuite :
-- le stockage n'admet un objet que pour une capture enregistrée du compte — il n'est donc
-- jamais un espace libre, et le plafond des lignes plafonne les fichiers (200 × 5 Mo).
-- Lecture par URL signée courte (l'app), jamais d'URL publique.
-- -----------------------------------------------------------------------------
create table if not exists public.interview_file (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  interview_id uuid not null,
  exercise_id  uuid,
  position     int not null default 0
               constraint interview_file_position_check check (position between 0 and 999),
  storage_path text not null unique,
  mime         text not null
               constraint interview_file_mime_check check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes        int not null
               constraint interview_file_bytes_check check (bytes between 1 and 5242880),
  sha256       text constraint interview_file_sha256_check check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  caption      text constraint interview_file_caption_check check (caption is null or char_length(caption) <= 200),
  captured_at  timestamptz,
  import_key   text constraint interview_file_import_key_check
               check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at   timestamptz not null default now(),
  constraint interview_file_path_check check (
    storage_path = user_id::text || '/' || interview_id::text || '/' || id::text || '.'
                   || case mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end
  ),
  constraint interview_file_interview_fkey foreign key (interview_id, user_id)
    references public.interview (id, user_id) on delete cascade,
  constraint interview_file_exercise_fkey foreign key (exercise_id, interview_id, user_id)
    references public.interview_exercise (id, interview_id, user_id) on delete cascade,
  constraint interview_file_import_key unique (user_id, import_key)
);

create index if not exists interview_file_interview on public.interview_file (interview_id, position);
create index if not exists interview_file_user on public.interview_file (user_id);

alter table public.interview_file enable row level security;
drop policy if exists interview_file_own on public.interview_file;
create policy interview_file_own on public.interview_file for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview_file from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_file to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('interview-files', 'interview-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists interview_files_self_select on storage.objects;
drop policy if exists interview_files_self_insert on storage.objects;
drop policy if exists interview_files_self_delete on storage.objects;

create policy interview_files_self_select on storage.objects for select to authenticated
  using (bucket_id = 'interview-files'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Déposer : seulement au chemin d'une capture enregistrée du compte. Pas de politique de
-- mise à jour : un objet ne se remplace pas, il se retire puis se redépose.
create policy interview_files_self_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'interview-files'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and exists (select 1 from public.interview_file f
                          where f.storage_path = objects.name and f.user_id = (select auth.uid())));
create policy interview_files_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'interview-files'
         and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- Essais du mode « S'entraîner » : le code, les tests de la personne, le temps passé et ce
-- que les tests ont dit (exécutés dans SON navigateur : la base ne lance jamais de code).
-- Les 50 derniers essais d'un exercice sont gardés, les plus anciens s'effacent.
-- -----------------------------------------------------------------------------
create table if not exists public.interview_attempt (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id        uuid not null,
  started_at         timestamptz not null,
  finished_at        timestamptz not null default now(),
  elapsed_seconds    int not null
                     constraint interview_attempt_elapsed_check check (elapsed_seconds between 0 and 86400),
  time_limit_seconds int constraint interview_attempt_limit_check
                     check (time_limit_seconds is null or time_limit_seconds between 60 and 36000),
  code               text not null
                     constraint interview_attempt_code_check check (char_length(code) <= 100000),
  tests              text constraint interview_attempt_tests_check check (tests is null or char_length(tests) <= 50000),
  status             text not null
                     constraint interview_attempt_status_check
                     check (status in ('passed', 'failed', 'error', 'timeout', 'no_tests')),
  passed             int not null default 0 constraint interview_attempt_passed_check check (passed between 0 and 1000),
  failed             int not null default 0 constraint interview_attempt_failed_check check (failed between 0 and 1000),
  output             text constraint interview_attempt_output_check check (output is null or char_length(output) <= 20000),
  results            jsonb not null default '[]'::jsonb
                     constraint interview_attempt_results_check
                     check (jsonb_typeof(results) = 'array' and jsonb_array_length(results) <= 200
                            and octet_length(results::text) <= 65536),
  -- clock_timestamp : plusieurs essais d'une même transaction restent ordonnés.
  created_at         timestamptz not null default clock_timestamp(),
  constraint interview_attempt_times_check check (finished_at >= started_at),
  constraint interview_attempt_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade
);

create index if not exists interview_attempt_exercise on public.interview_attempt (exercise_id, created_at desc);

create or replace function public.interview_attempt_keep_recent() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.interview_attempt a
   where a.exercise_id = new.exercise_id
     and a.id not in (select k.id from public.interview_attempt k
                       where k.exercise_id = new.exercise_id
                       order by k.created_at desc, k.id desc
                       limit 50);
  return null;
end $$;

drop trigger if exists interview_attempt_keep_recent on public.interview_attempt;
create trigger interview_attempt_keep_recent after insert on public.interview_attempt
  for each row execute function public.interview_attempt_keep_recent();

alter table public.interview_attempt enable row level security;
drop policy if exists interview_attempt_own on public.interview_attempt;
create policy interview_attempt_own on public.interview_attempt for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.interview_attempt from public, anon, authenticated, service_role;
grant select, insert, delete on public.interview_attempt to authenticated;
revoke all on function public.interview_attempt_keep_recent() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Plafonds par compte (garde-fou d'abus, comme `todo`) : au-delà, l'écriture est refusée,
-- l'app le dit, rien n'est perdu. Compté sous le jeton de la personne (ses lignes).
-- -----------------------------------------------------------------------------
create or replace function public.interview_row_cap() returns trigger
language plpgsql set search_path = '' as $$
declare
  cap int := tg_argv[0]::int;
  n   bigint;
begin
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= cap then
    raise exception '%_cap: % lignes au plus par compte', tg_table_name, cap using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.interview_row_cap() from public, anon, authenticated;

drop trigger if exists interview_cap on public.interview;
create trigger interview_cap before insert on public.interview
  for each row execute function public.interview_row_cap('500');
drop trigger if exists interview_exercise_cap on public.interview_exercise;
create trigger interview_exercise_cap before insert on public.interview_exercise
  for each row execute function public.interview_row_cap('2000');
drop trigger if exists interview_answer_cap on public.interview_answer;
create trigger interview_answer_cap before insert on public.interview_answer
  for each row execute function public.interview_row_cap('2000');
drop trigger if exists interview_resource_cap on public.interview_resource;
create trigger interview_resource_cap before insert on public.interview_resource
  for each row execute function public.interview_row_cap('1000');
-- 200 captures × 5 Mo : le plafond des fichiers du compte (un objet = une capture).
drop trigger if exists interview_file_cap on public.interview_file;
create trigger interview_file_cap before insert on public.interview_file
  for each row execute function public.interview_row_cap('200');

drop trigger if exists interview_touch on public.interview;
create trigger interview_touch before update on public.interview
  for each row execute function public.touch_updated_at();
drop trigger if exists interview_exercise_touch on public.interview_exercise;
create trigger interview_exercise_touch before update on public.interview_exercise
  for each row execute function public.touch_updated_at();

notify pgrst, 'reload schema';
