-- =============================================================================
-- 084 — Copilote : ce qu'est devenu chaque champ.
--
-- Une ligne par champ et par remplissage, écrite à la fin (envoi ou abandon). Sert UNE
-- mesure : « champs justes du premier coup » — par ATS, par pilote, par source.
-- AUCUNE valeur, AUCUNE empreinte de valeur (l'empreinte de « Yes » se devine) : des
-- booléens seulement. Vaut donc aussi pour les champs sensibles.
--
-- Suppose : 080. Additive. Retour arrière : drop view copilot_first_try ; drop table.
-- =============================================================================
create table if not exists public.copilot_field_outcome (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id       uuid not null references public.copilot_run(id) on delete cascade,
  field_key    text not null check (char_length(field_key) <= 200),
  provider     text,
  widget       text,          -- pilote utilisé : text, native_select, react_select, radio_group, phone_intl, file…
  qtype        text,
  class        text,          -- plain | free_text | work_auth | eeo | attestation
  source       text not null check (source in ('profile','memory','alias','rule','llm','page','none')),
  confidence   text check (confidence in ('high','medium','low')),
  required     boolean not null default false,
  written      boolean not null,   -- le copilote a écrit dans la page
  verified     boolean,            -- la relecture de la page montre la valeur voulue
  final_same   boolean,            -- à l'envoi : valeur finale = valeur proposée (null : jamais envoyé)
  final_empty  boolean,            -- à l'envoi : le champ est parti vide
  -- La personne a RELU ce champ avant l'envoi (« ok » dans le panneau, ou une correction).
  -- null : sans objet (champ sûr). Choix de Ben du 07/10 : un champ « à vérifier » est
  -- écrit dans la page ; on mesure donc ce qui part sans relecture.
  reviewed     boolean,
  corrected_in text check (corrected_in in ('panel','page')),
  created_at   timestamptz not null default now(),
  unique (run_id, field_key)
);
alter table public.copilot_field_outcome add column if not exists reviewed boolean;
create index if not exists copilot_field_outcome_user_idx
  on public.copilot_field_outcome (user_id, created_at desc);

alter table public.copilot_field_outcome enable row level security;
drop policy if exists copilot_field_outcome_own on public.copilot_field_outcome;
create policy copilot_field_outcome_own on public.copilot_field_outcome for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.copilot_field_outcome from public, anon, authenticated;
grant select, insert on public.copilot_field_outcome to authenticated;
grant all on public.copilot_field_outcome to service_role;

-- Champs justes du premier coup : parmi les champs partis NON VIDES dans une candidature
-- envoyée, part de ceux que le copilote avait écrits et que la personne n'a pas changés.
-- security_invoker : chacun ne voit que ses lignes.
create or replace view public.copilot_first_try
with (security_invoker = true) as
select o.user_id, o.provider, o.widget, o.source,
       count(*) filter (where o.final_empty is false)                              as sent_fields,
       count(*) filter (where o.final_empty is false and o.written and o.final_same) as right_first_time,
       count(*) filter (where o.final_empty is false and o.corrected_in is not null) as corrected,
       count(*) filter (where o.final_empty is false and not o.written)            as left_to_person,
       count(*) filter (where o.written and o.verified is false)                   as write_failed,
       -- « à vérifier » écrits par le copilote et partis sans que la personne les ait relus
       count(*) filter (where o.final_empty is false and o.written
                              and o.confidence in ('medium','low')
                              and o.reviewed is not true)                          as sent_unreviewed
  from public.copilot_field_outcome o
  join public.copilot_run r on r.id = o.run_id and r.state = 'submitted'
 group by 1, 2, 3, 4;
revoke all on public.copilot_first_try from public, anon;
grant select on public.copilot_first_try to authenticated, service_role;
