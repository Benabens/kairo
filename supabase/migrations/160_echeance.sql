-- =============================================================================
-- 160 — Échéances, par compte (20/10/2026, demande de Ben : « une feature à part avec
--       toutes les deadlines », et « lâcher un texte » pour les mettre à jour d'un coup).
--
-- Une échéance = ce que la personne doit faire, ou à quoi elle doit être, et quand
-- (glossaire : CONTEXT.md ; décision : docs/adr/0001-echeance-source-unique-agenda.md) :
--
--   kind        interview | test | candidature | relance | autre ;
--   timing      at (rendez-vous : commence à) | before (à rendre avant) ;
--   precision   le « quand » : time (jour + heure), day (jour), approx (« ~ », avec ou sans
--               heure), none (sans date) — `echeance_when_check` tient la cohérence ;
--   due_day     le jour, dans le fuseau du compte ; due_at l'instant quand l'heure est dite ;
--   plan_day    le jour prévu par la personne (« à faire mercredi ») ;
--   application_id  la candidature rattachée, DU MÊME compte (`echeance_application_owner`) ;
--               la candidature supprimée, l'échéance reste (son entreprise est écrite à côté) ;
--   source      manual (écrite dans Kairo) | paste (lecture d'un bilan validée) | email
--               (suivi des e-mails, session mailsync : il écrit ici en service_role) ;
--   source_key  la clé d'origine, unique par compte : `event:<étape>` (timeline), `email:<message>`
--               (mailsync) — rejouer n'écrit rien ; un bilan validé n'en pose pas (la lecture
--               reconnaît une échéance déjà là par l'entreprise, le type et le jour) ;
--   quote       la citation du texte d'origine (bilan collé, e-mail), 500 caractères au plus :
--               jamais le texte entier.
--
-- Les dates limites du catalogue et les rappels du Réseau ne sont PAS recopiés ici : l'app
-- les lit là où ils vivent et les range avec les échéances (une seule fonction, lib/agenda).
--
-- Reprise : les étapes de la timeline qui sont des rendez-vous à venir (entretien daté
-- d'aujourd'hui ou plus tard, test en ligne à rendre) deviennent des échéances (clé
-- `event:<étape>`), une fois. Désormais l'app écrit l'échéance en même temps que l'étape. Une
-- étape lue dans un e-mail (source `email`) n'est pas reprise : son échéance est celle du suivi
-- des e-mails (clé `email:…`), que son « Annuler » retire.
--
-- Lu et écrit par la personne sous son jeton ; le worker des e-mails écrit pour un compte
-- (service_role, filtre sur ce compte). Garde-fou d'abus : 2 000 lignes par compte.
--
-- Suppose : tenancy (030-036), timeline (022). ADDITIVE : une table de plus, et des lignes
-- dans cette table seulement. Rejouable. Sans elle, l'app lit l'agenda comme avant (étapes
-- datées de la timeline) et la page Échéances dit qu'elle n'est pas encore disponible.
-- Retour arrière : supabase/rollback/160_echeance_down.sql.
-- =============================================================================

create table if not exists public.echeance (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind           text not null
                 constraint echeance_kind_check
                 check (kind in ('interview', 'test', 'candidature', 'relance', 'autre')),
  title          text not null
                 constraint echeance_title_check check (char_length(btrim(title)) between 1 and 200),
  company        text
                 constraint echeance_company_check
                 check (company is null or char_length(btrim(company)) between 1 and 200),
  application_id uuid references public.application(id) on delete set null,
  timing         text not null default 'before'
                 constraint echeance_timing_check check (timing in ('at', 'before')),
  precision      text not null
                 constraint echeance_precision_check check (precision in ('time', 'day', 'approx', 'none')),
  due_day        date,
  due_at         timestamptz,
  duration_min   int
                 constraint echeance_duration_check check (duration_min is null or duration_min between 1 and 1440),
  plan_day       date,
  platform       text
                 constraint echeance_platform_check check (platform is null or char_length(platform) <= 120),
  language       text
                 constraint echeance_language_check check (language is null or char_length(language) <= 60),
  link           text
                 constraint echeance_link_check
                 check (link is null or (char_length(link) <= 2000 and link ~* '^https?://[^\s]+$')),
  note           text
                 constraint echeance_note_check check (note is null or char_length(note) <= 500),
  done_at        timestamptz,
  source         text not null default 'manual'
                 constraint echeance_source_check check (source in ('manual', 'paste', 'email')),
  source_key     text
                 constraint echeance_source_key_check
                 check (source_key is null or source_key ~ '^[a-z]+:[A-Za-z0-9._:@<>+=/-]{1,200}$'),
  quote          text
                 constraint echeance_quote_check check (quote is null or char_length(quote) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- Le « quand » : sans date = ni jour ni heure ; au jour = un jour sans heure ; précis = les
  -- deux ; approximatif = un jour (l'heure, si elle est dite, est approximative aussi).
  constraint echeance_when_check check (
    (precision = 'none' and due_day is null and due_at is null)
    or (precision = 'day' and due_day is not null and due_at is null)
    or (precision = 'time' and due_day is not null and due_at is not null)
    or (precision = 'approx' and due_day is not null)
  ),
  constraint echeance_source_key unique (user_id, source_key)
);

create index if not exists echeance_user_day on public.echeance (user_id, due_day);
create index if not exists echeance_application on public.echeance (application_id) where application_id is not null;

comment on table public.echeance is
  'Échéances du compte : entretiens, tests en ligne, dates limites, relances programmées (160).';

-- La candidature rattachée est une candidature du MÊME compte (la clé étrangère seule ne le
-- garantit pas : elle ne voit pas la RLS). Lue sous le jeton de la personne ou du worker.
create or replace function public.echeance_application_owner() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.application_id is not null and not exists (
    select 1 from public.application a where a.id = new.application_id and a.user_id = new.user_id
  ) then
    raise exception 'echeance_application_owner : candidature d''un autre compte ou introuvable'
      using errcode = '23503';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists echeance_application_owner on public.echeance;
create trigger echeance_application_owner before insert or update on public.echeance
  for each row execute function public.echeance_application_owner();

-- 2 000 lignes par compte : au-delà, l'écriture est refusée (l'app le dit, rien n'est perdu).
create or replace function public.echeance_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.echeance where user_id = new.user_id) >= 2000 then
    raise exception 'echeance_cap: 2000 échéances au plus par compte' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists echeance_cap on public.echeance;
create trigger echeance_cap before insert on public.echeance for each row execute function public.echeance_cap();

alter table public.echeance enable row level security;
drop policy if exists echeance_own on public.echeance;
create policy echeance_own on public.echeance for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.echeance from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.echeance to authenticated;
-- Le worker du suivi des e-mails (mailsync) : il écrit pour un compte, il ne supprime rien.
grant select, insert, update on public.echeance to service_role;
revoke all on function public.echeance_application_owner() from public, anon, authenticated;
revoke all on function public.echeance_cap() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reprise : les rendez-vous à venir de la timeline (une fois, clé `event:<étape>`).
-- Le jour se lit dans le fuseau du compte par défaut (Europe/Zurich) : une étape saisie
-- dans la fiche est datée à midi UTC, un test « à faire avant le » à minuit UTC.
-- -----------------------------------------------------------------------------
insert into public.echeance
  (user_id, kind, title, company, application_id, timing, precision, due_day, link, note, source, source_key)
select a.user_id,
       case when e.step = 'oa' then 'test' else 'interview' end,
       case e.step
         when 'oa' then 'Test en ligne'
         when 'phone_screen' then 'Appel de présélection'
         when 'tech_interview' then 'Entretien technique'
         else 'Dernier tour'
       end,
       left(nullif(btrim(o.company), ''), 200),
       a.id,
       case when e.step = 'oa' then 'before' else 'at' end,
       'day',
       ((case when e.step = 'oa' then e.due_at else e.occurred_at end) at time zone 'Europe/Zurich')::date,
       case when e.link ~* '^https?://[^\s]+$' and char_length(e.link) <= 2000 then e.link end,
       left(nullif(btrim(e.note), ''), 500),
       'manual',
       'event:' || e.id
from public.application_event e
join public.application a on a.id = e.application_id
left join public.opportunity o on o.id = a.opportunity_id
where e.source <> 'email'
  and ((e.step = 'oa' and e.due_at is not null
        and (e.due_at at time zone 'Europe/Zurich')::date >= (now() at time zone 'Europe/Zurich')::date)
    or (e.step in ('phone_screen', 'tech_interview', 'final_round')
        and (e.occurred_at at time zone 'Europe/Zurich')::date >= (now() at time zone 'Europe/Zurich')::date))
  -- Déjà là (le suivi des e-mails l'a écrite avec sa propre clé, ou la personne) : pas de doublon.
  and not exists (
    select 1 from public.echeance x
    where x.application_id = a.id
      and x.kind = case when e.step = 'oa' then 'test' else 'interview' end
      and x.due_day = ((case when e.step = 'oa' then e.due_at else e.occurred_at end) at time zone 'Europe/Zurich')::date)
on conflict (user_id, source_key) do nothing;

notify pgrst, 'reload schema';
