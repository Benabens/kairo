-- =============================================================================
-- 195 — Entretiens › Questions : la banque d'entraînement, par compte (27/10/2026, brief de
-- Cowork « questions »).
--
-- Chaque question déjà rencontrée — un exercice d'un test en ligne comme une question posée en
-- entretien — est un `interview_exercise` (142) : la banque n'en recopie rien. Elle ajoute ce
-- que la personne fait de la question pour la retravailler :
--
--   interview_review   un état par question : à revoir (to_review) · en cours (learning) ·
--                      maîtrisée (mastered), la dernière révision et leur nombre, une réponse
--                      modèle et des notes, écrites par la personne ;
--   interview_tag      ses compétences, posées ou retirées par la personne. Les compétences
--                      PROPOSÉES par les règles (mots-clés, app/src/lib/questions/tags.ts) ne
--                      sont pas écrites ici : elles se calculent à la lecture et se montrent
--                      comme proposées, avec leur raison. Une ligne « added » = la personne l'a
--                      posée (ou a gardé une proposition) ; « removed » = elle a retiré une
--                      proposition, qui ne revient plus. Un tag qu'elle crée porte son libellé.
--
-- `interview_review_mark` enregistre une révision d'un coup (état, date, compteur), sous le jeton
-- de la personne (security invoker : RLS et verrou du paywall s'appliquent).
--
-- CONFIDENTIALITÉ : comme la 142, tout est au compte seul (RLS `user_id = (select auth.uid())`,
-- clé étrangère composée (exercice, compte) : une ligne est toujours du compte de sa question).
-- Ni visiteur ni worker (service_role) n'y ont accès ; aucun modèle d'IA ne lit ces tables.
-- Verrou du paywall (140, 170) posé ici. Garde-fous d'abus : une révision par question (les
-- questions sont plafonnées à 2 000 par la 142), 20 000 tags par compte.
--
-- Suppose : tenancy (030-036), paywall (140), entretiens (142). ADDITIVE : deux tables, une
-- fonction ; rien d'existant n'est touché. Rejouable. Sans elle, l'app tourne : la page Questions
-- liste les questions mais dit que l'état, la réponse modèle et les compétences gardées ne sont
-- pas encore disponibles.
-- Retour arrière : supabase/rollback/195_interview_questions_down.sql.
-- =============================================================================

create table if not exists public.interview_review (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id   uuid not null,
  status        text not null default 'to_review'
                constraint interview_review_status_check
                check (status in ('to_review', 'learning', 'mastered')),
  reviewed_at   timestamptz,
  review_count  int not null default 0
                constraint interview_review_count_check check (review_count between 0 and 100000),
  model_answer  text constraint interview_review_model_answer_check
                check (model_answer is null or char_length(model_answer) <= 20000),
  notes         text constraint interview_review_notes_check
                check (notes is null or char_length(notes) <= 20000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint interview_review_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade,
  constraint interview_review_one unique (user_id, exercise_id)
);

create index if not exists interview_review_exercise on public.interview_review (exercise_id);

alter table public.interview_review enable row level security;
drop policy if exists interview_review_own on public.interview_review;
create policy interview_review_own on public.interview_review for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Paywall (140, 170) : sans abonnement en cours, rien ne se lit ni ne s'écrit (drapeau faux : sans effet).
drop policy if exists paywall on public.interview_review;
create policy paywall on public.interview_review as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.interview_review from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_review to authenticated;

drop trigger if exists interview_review_touch on public.interview_review;
create trigger interview_review_touch before update on public.interview_review
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Compétences d'une question posées (ou retirées) par la personne. `tag` = la clé : minuscules,
-- chiffres, et « + # . - » (« c++ », « c# », « api-rest ») ; `label` = le libellé d'un tag
-- qu'elle a créé (nul pour un tag du vocabulaire de Kairo, dont le libellé vit dans le code).
-- -----------------------------------------------------------------------------
create table if not exists public.interview_tag (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id  uuid not null,
  tag          text not null
               constraint interview_tag_tag_check check (tag ~ '^[a-z0-9][a-z0-9+#.-]{0,39}$'),
  label        text constraint interview_tag_label_check
               check (label is null or (btrim(label) <> '' and char_length(label) <= 40)),
  mode         text not null default 'added'
               constraint interview_tag_mode_check check (mode in ('added', 'removed')),
  created_at   timestamptz not null default now(),
  constraint interview_tag_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade,
  constraint interview_tag_one unique (user_id, exercise_id, tag)
);

create index if not exists interview_tag_exercise on public.interview_tag (exercise_id);
-- Le plafond compte les lignes du compte : sans cet index, un balayage de toute la table.
create index if not exists interview_tag_user on public.interview_tag (user_id);

alter table public.interview_tag enable row level security;
drop policy if exists interview_tag_own on public.interview_tag;
create policy interview_tag_own on public.interview_tag for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.interview_tag;
create policy paywall on public.interview_tag as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.interview_tag from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.interview_tag to authenticated;

-- 20 000 tags par compte (garde-fou d'abus, même fonction que la 142) : au-delà, l'ajout est
-- refusé, l'app le dit, rien n'est perdu.
drop trigger if exists interview_tag_cap on public.interview_tag;
create trigger interview_tag_cap before insert on public.interview_tag
  for each row execute function public.interview_row_cap('20000');

-- -----------------------------------------------------------------------------
-- Une révision : l'état choisi, maintenant, et une de plus — d'un coup, sans lire avant
-- d'écrire. Sous le jeton de la personne (security invoker) : sa RLS et le verrou du paywall
-- s'appliquent ; une question d'un autre compte est refusée par la clé étrangère composée.
-- -----------------------------------------------------------------------------
create or replace function public.interview_review_mark(p_exercise_id uuid, p_status text)
returns table (status text, reviewed_at timestamptz, review_count int)
language sql
security invoker
set search_path = ''
as $$
  insert into public.interview_review as r (user_id, exercise_id, status, reviewed_at, review_count)
  values ((select auth.uid()), p_exercise_id, p_status, now(), 1)
  on conflict (user_id, exercise_id) do update
    set status = excluded.status,
        reviewed_at = excluded.reviewed_at,
        review_count = least(r.review_count + 1, 100000)
  returning r.status, r.reviewed_at, r.review_count;
$$;

revoke all on function public.interview_review_mark(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.interview_review_mark(uuid, text) to authenticated;

notify pgrst, 'reload schema';
