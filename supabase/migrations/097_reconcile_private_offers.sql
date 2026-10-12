-- =============================================================================
-- 097 — Relier une offre ajoutée à la main à l'offre du catalogue qui la rejoint
--
-- Chantier « couverture des sources » (docs/SOURCES.md § Réconciliation). Un compte ajoute
-- une annonce à la main (offre PRIVÉE, `added_by`) parce que Kairo ne la connaît pas.
-- Plus tard un connecteur la collecte : le catalogue porte alors la même annonce, avec sa
-- description complète et ses dates, et le compte la voit en double.
--
--   kairo_reconcile_private_offers(p_user, p_apply)
--     pour chaque offre privée dont la clé d'annonce (`url_key`, migration 096) est celle
--     d'une offre du catalogue QUE CE COMPTE VOIT :
--       · la candidature (statut, notes, dossier, relances) change d'offre — elle garde son
--         identifiant, donc son journal, ses étapes et ses pièces la suivent ;
--       · la lecture du compte (note, éligibilité) suit, sauf si le compte en a déjà une
--         sur l'offre du catalogue (faite sur le texte complet : c'est elle qu'on garde) ;
--       · une ligne du journal dit ce qui s'est passé ;
--       · l'offre privée est copiée dans `opportunity_merge_log`, puis supprimée.
--     `p_apply = false` (défaut) : ne change rien, rend ce qui serait fait.
--     Jamais reliée : une offre que le compte suit DÉJÀ au catalogue (deux candidatures ne
--     se fusionnent pas toutes seules), une offre du catalogue qu'il ne voit pas.
--
-- service_role seulement (l'ingestion l'appelle après chaque scan). Rien n'est perdu :
-- `opportunity_merge_log` garde l'offre privée telle qu'elle était.
--
-- PRÉREQUIS : 091 (`duplicate_of`) et 096 (`url_key`). ADDITIVE. Retour arrière : supabase/rollback/097_reconcile_private_offers_down.sql.
-- =============================================================================

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'opportunity' and column_name = 'url_key'
  ) then
    raise exception '097 : la colonne opportunity.url_key manque — appliquer d''abord la migration 096';
  end if;
end $$;

create table if not exists public.opportunity_merge_log (
  id           bigint generated always as identity primary key,
  merged_at    timestamptz not null default now(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  private_id   uuid not null,
  catalogue_id uuid not null,
  url_key      text not null,
  -- L'offre privée telle que le compte l'avait saisie (pour la rétablir à la main au besoin).
  private_row  jsonb not null
);

comment on table public.opportunity_merge_log is
  'Offres privées reliées à une offre du catalogue (097) : la copie de ce qui a été retiré.';

alter table public.opportunity_merge_log enable row level security;
revoke all on public.opportunity_merge_log from anon, authenticated;
grant all on public.opportunity_merge_log to service_role;

create or replace function public.kairo_reconcile_private_offers(
  p_user  uuid default null,
  p_apply boolean default false
)
returns table (private_id uuid, catalogue_id uuid, account uuid, action text)
language plpgsql
set search_path = ''
as $$
declare
  v_pair  record;
  v_owner uuid := public.kairo_owner_id();
begin
  for v_pair in
    select p.id as private_id, p.added_by as account, p.url_key, c.id as catalogue_id
    from public.opportunity p
    cross join lateral (
      -- L'offre du catalogue que ce compte voit pour cette annonce. `url_key` reconnaît
      -- l'annonce ; si la ligne trouvée est une copie cachée (`duplicate_of`, 091), c'est la
      -- ligne GARDÉE de son groupe qui reçoit la candidature — la version directe quand il y
      -- en a une. La visibilité se juge sur cette ligne-là. S'il y en a plusieurs : une ligne
      -- visible d'abord, une page carrière avant une reprise, puis la plus récemment vue.
      select k.id
      from public.opportunity o
      join public.opportunity k on k.id = coalesce(o.duplicate_of, o.id)
      where o.added_by is null
        and k.added_by is null
        and o.url_key = p.url_key
        and (not k.owner_only or p.added_by = v_owner)
      order by (o.duplicate_of is not null), k.owner_only, o.scraped_at desc, o.id
      limit 1
    ) c
    where p.added_by is not null
      and p.url_key is not null
      and (p_user is null or p.added_by = p_user)
    order by p.added_by, p.id
  loop
    private_id := v_pair.private_id;
    catalogue_id := v_pair.catalogue_id;
    account := v_pair.account;

    if exists (
      select 1 from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.catalogue_id
    ) and exists (
      select 1 from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id
    ) then
      action := 'laissée : le compte suit déjà les deux offres';
      return next;
      continue;
    end if;

    action := case when p_apply then 'reliée' else 'à relier' end;
    if p_apply then
      insert into public.opportunity_merge_log (user_id, private_id, catalogue_id, url_key, private_row)
      select v_pair.account, v_pair.private_id, v_pair.catalogue_id, v_pair.url_key, to_jsonb(p)
      from public.opportunity p where p.id = v_pair.private_id;

      insert into public.activity (application_id, user_id, type, content)
      select a.id, a.user_id, 'note',
             'Offre reliée à l''annonce de la page carrière (même adresse) : description et dates à jour.'
      from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id;

      update public.application a
         set opportunity_id = v_pair.catalogue_id
       where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id;

      -- La lecture du compte suit l'offre, sauf s'il en a déjà une sur celle du catalogue.
      update public.opportunity_user ou
         set opportunity_id = v_pair.catalogue_id
       where ou.user_id = v_pair.account and ou.opportunity_id = v_pair.private_id
         and not exists (
           select 1 from public.opportunity_user kept
           where kept.user_id = v_pair.account and kept.opportunity_id = v_pair.catalogue_id);

      delete from public.opportunity p where p.id = v_pair.private_id;
    end if;
    return next;
  end loop;
end $$;

revoke all on function public.kairo_reconcile_private_offers(uuid, boolean) from public, anon, authenticated;
grant execute on function public.kairo_reconcile_private_offers(uuid, boolean) to service_role;

comment on function public.kairo_reconcile_private_offers(uuid, boolean) is
  'Relie les offres ajoutées à la main à l''offre du catalogue de même clé d''annonce (essai à blanc par défaut).';

notify pgrst, 'reload schema';
