-- =============================================================================
-- 112 — Le formulaire officiel d'une candidature (offre vue sur un agrégateur)
--
-- Série du 13/10/2026, point 14 : sur une offre sourcée LinkedIn ou Indeed, « Candidater avec
-- le copilote » ouvrait l'agrégateur — où le copilote ne lit ni n'écrit rien. Kairo ne lit
-- jamais un agrégateur par robot : quand le catalogue ne tient pas la même annonce d'une page
-- carrière (`opportunity.duplicate_of`, 091), c'est la PERSONNE qui dit où candidater.
--
--   application_official_form   une ligne par candidature : l'adresse de la page de candidature
--                               chez l'employeur, choisie ou collée par la personne.
--
-- Une table à part, pas une colonne d'`application` : l'app lit ses candidatures par une liste
-- de colonnes nommées, et aucun code en prod ne doit dépendre d'une migration pas encore
-- appliquée. Sans cette table, rien ne casse : l'adresse de l'offre reste celle qu'on ouvre.
--
-- La base tient elle-même ce qui compte : https, jamais un agrégateur, et seulement sur SA
-- candidature. ADDITIVE, ré-exécutable.
-- Retour arrière : supabase/rollback/112_application_official_form_down.sql.
-- =============================================================================

create table if not exists public.application_official_form (
  application_id uuid primary key references public.application(id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  url            text not null,
  chosen_at      timestamptz not null default now(),
  constraint application_official_form_url_check check (
    char_length(url) <= 2048
    -- https, un nom d'hôte à point, ni identifiants ni espace.
    and url ~ '^https://[^/@?#[:space:]]+\.[^/@?#[:space:]]+([/?#][^[:space:]]*)?$'
    -- Jamais un agrégateur : le copilote n'y lit ni n'y écrit rien (même table que l'app, lib/ats.ts).
    -- Ni sous un nom d'hôte à point final, ni avec des paramètres sans chemin.
    and url !~* '^https://([^/?#]*\.)?(linkedin\.com|licdn\.com|lnkd\.in|indeed\.[a-z]{2,4}(\.[a-z]{2})?)\.?(:[0-9]+)?([/?#]|$)'
  )
);

comment on table public.application_official_form is
  'Adresse du formulaire officiel d''une candidature, donnée par la personne quand l''offre vient d''un agrégateur (112).';

create index if not exists application_official_form_user_idx on public.application_official_form (user_id);

alter table public.application_official_form enable row level security;
drop policy if exists application_official_form_own on public.application_official_form;
create policy application_official_form_own on public.application_official_form for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    -- Sur SA candidature seulement (lue sous sa propre RLS).
    and exists (select 1 from public.application a
                 where a.id = application_id and a.user_id = (select auth.uid()))
  );
revoke all on public.application_official_form from public, anon;
grant select, insert, update, delete on public.application_official_form to authenticated;
grant all on public.application_official_form to service_role;

notify pgrst, 'reload schema';
