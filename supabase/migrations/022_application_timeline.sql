-- Suivi natif des candidatures (28/09/2026) : UNE timeline par candidature. Additif.
-- application_event : chaque étape datée (préparation → envoyé → OA / phone screen / entretien n /
-- superday → offre / refus / sans nouvelles), source manual | runner | email (email = phase 2).
-- application.current_step / next_due_at : colonnes dérivées (tri, affichage) ; next_action existe déjà.
-- Le kanban (status) reste et se DÉDUIT de l'étape courante (mapping explicite dans app/src/lib/timeline.ts,
-- testé). Backfill : une étape par carte existante d'après son statut — rien n'est perdu.

create table if not exists public.application_event (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.application(id) on delete cascade,
  step           text not null,
  occurred_at    timestamptz not null default now(),
  due_at         timestamptz,
  note           text,
  link           text,
  source         text not null default 'manual' check (source in ('manual','runner','email')),
  created_at     timestamptz not null default now()
);
create index if not exists application_event_app_idx on public.application_event (application_id, occurred_at desc);

alter table public.application
  add column if not exists current_step text,
  add column if not exists next_due_at  timestamptz;

alter table public.application_event enable row level security;
drop policy if exists application_event_owner on public.application_event;
create policy application_event_owner on public.application_event for all to authenticated
  using (public.kairo_is_owner()) with check (public.kairo_is_owner());

-- Backfill des cartes existantes (idempotent : seulement celles sans étape).
insert into public.application_event (application_id, step, occurred_at, source)
select a.id,
       case a.status
         when 'saved'       then case when a.apply_status is null then 'wishlist' else 'prep_' || a.apply_status end
         when 'applied'     then 'sent'
         when 'followed_up' then 'followed_up'
         when 'replied'     then 'replied'
         when 'interview'   then 'tech_interview'
         when 'offer'       then 'offer'
         when 'rejected'    then 'rejected'
         when 'ghosted'     then 'ghosted'
         when 'ignored'     then 'ignored'
         else 'wishlist' end,
       coalesce(a.last_contact_at::timestamptz, a.applied_at::timestamptz, a.updated_at, a.created_at),
       'manual'
from public.application a
where not exists (select 1 from public.application_event e where e.application_id = a.id);

update public.application a set current_step = e.step
from (select distinct on (application_id) application_id, step
      from public.application_event order by application_id, occurred_at desc, created_at desc) e
where e.application_id = a.id and a.current_step is null;
