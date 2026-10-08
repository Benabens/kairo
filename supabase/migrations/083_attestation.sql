-- 083 — Copilote : cases de consentement et d'attestation (spec § 7.5 ; annexe COPILOT-SPEC-SQL).
--
-- Règle de Ben : une case d'attestation n'est JAMAIS cochée d'office — seulement selon un
-- choix enregistré PAR TYPE de case, sous le jeton de la personne. Son choix du 07/10 pour SON
-- compte (« je veux qu'il fasse tout tout seul ») : « cocher pour moi » pour les dix types —
-- dix lignes écrites sous son jeton à la première ouverture du copilote, et montrées. Pour
-- tout autre compte : aucune ligne, donc « me demander ». Il n'existe aucun chemin où
-- l'absence de ligne vaut accord.
--
--   attestation_choice  : le choix de la personne pour un type — « cocher » (appliquer
--                         l'accord), « laisser » (appliquer le refus), « demander ».
--   attestation_wording : une formulation précise (empreinte) qu'ELLE a rangée dans un type,
--                         quand le code ne la reconnaissait pas. Une case n'est cochée que si
--                         son type est sur « cocher » ET qu'elle est reconnue par une règle
--                         écrite du code ou rangée ici par elle — jamais par un modèle.
--
-- Le type « other » (inconnu) n'a jamais de choix : une case qu'aucune règle ne reconnaît se
-- décide à la main, quel que soit le compte.
--
-- Écart avec l'annexe : le choix « ask » s'écrit (l'annexe le disait par l'absence de ligne).
-- Il faut savoir que les règles du propriétaire ONT été posées : sans cela, les repasser
-- toutes sur « me demander » (zéro ligne) les ferait reposer sur « cocher » à l'ouverture
-- suivante — derrière son dos. Pas de ligne vaut toujours « demander ».
--
-- Suppose : tenancy (030-036). Additive. Retour arrière : drop des 2 tables et de la fonction.

create table if not exists public.attestation_choice (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type       text not null check (type in (
               'truthfulness',     -- « je certifie que ces informations sont exactes »
               'privacy_notice',   -- « j'ai lu la politique de confidentialité »
               'data_processing',  -- « j'accepte le traitement de mes données pour cette candidature » (RGPD)
               'data_retention',   -- conserver mon dossier pour d'autres postes
               'talent_pool',      -- rejoindre le vivier / être recontacté
               'marketing',        -- recevoir des communications
               'background_check', -- accepter une vérification d'antécédents
               'criminal_record',  -- déclaration de casier
               'sanctions',        -- sanctions / contrôle des exportations
               'non_compete')),    -- absence de clause de non-concurrence
  choice     text not null check (choice in ('check', 'leave', 'ask')),
  decided_at timestamptz not null default now(),
  primary key (user_id, type)
);

create table if not exists public.attestation_wording (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fingerprint  text not null check (fingerprint ~ '^[0-9a-f]{24}$'),
  label        text not null check (char_length(label) between 1 and 2000),
  type         text not null check (type in (
                 'truthfulness','privacy_notice','data_processing','data_retention','talent_pool','marketing',
                 'background_check','criminal_record','sanctions','non_compete','other')),
  -- Le SENS de la case : cochée, elle vaut accord (le cas courant) ou refus (« cochez pour ne
  -- pas recevoir… », « cochez si vous avez été condamné »). La règle applique l'accord, pas le geste.
  checked_means text not null default 'accept' check (checked_means in ('accept','refuse')),
  confirmed_at timestamptz not null default now(),
  primary key (user_id, fingerprint)
);

alter table public.attestation_choice  enable row level security;
alter table public.attestation_wording enable row level security;
drop policy if exists attestation_choice_own  on public.attestation_choice;
drop policy if exists attestation_wording_own on public.attestation_wording;
create policy attestation_choice_own on public.attestation_choice for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy attestation_wording_own on public.attestation_wording for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Écrit sous le jeton de la personne seulement ; lu par les workers (le cerveau applique la règle).
revoke all on public.attestation_choice, public.attestation_wording
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.attestation_choice, public.attestation_wording
  to authenticated;
grant select on public.attestation_choice, public.attestation_wording to service_role;

-- ---------------------------------------------------------------------------------------
-- Les dix règles du propriétaire, posées UNE fois, sous son jeton (droits de l'appelant : la
-- RLS s'applique). Rend vrai quand elles viennent d'être écrites — l'app les lui montre alors.
-- Tout autre compte : rien n'est écrit. Déjà une ligne, quelle qu'elle soit : rien n'est touché.
-- ---------------------------------------------------------------------------------------
create or replace function public.attestation_owner_defaults()
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null or not public.kairo_is_owner() then
    return false;
  end if;
  if exists (select 1 from public.attestation_choice c where c.user_id = auth.uid()) then
    return false;
  end if;
  insert into public.attestation_choice (user_id, type, choice)
  select auth.uid(), t, 'check'
    from unnest(array['truthfulness','privacy_notice','data_processing','data_retention','talent_pool',
                      'marketing','background_check','criminal_record','sanctions','non_compete']) as t;
  return true;
end;
$$;

revoke all on function public.attestation_owner_defaults() from public, anon, service_role;
grant execute on function public.attestation_owner_defaults() to authenticated;
