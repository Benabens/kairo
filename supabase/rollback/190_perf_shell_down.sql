-- Retour arrière de la 190 (vitesse du shell) : le corps de `reseau_network_opportunities` de la
-- 032, l'aide et les deux lectures groupées (`shell_bundle`, `reseau_bundle`) retirées, l'index
-- partiel de la 152 rétabli à la place de l'index complet,
-- `inbox_view` à la mémoire par défaut, et « Mon CV » sans la valeur `paywall` (une ligne qui la
-- portait dit « closed », la seule valeur proche admise avant).
-- Rejouable.

create or replace function public.reseau_network_opportunities()
returns table (
  opportunity_id    uuid,
  person_id         uuid,
  organization_id   uuid,
  organization_name text,
  relation_kind     text
)
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  with keys as (
    select a.match_key, a.organization_id
    from reseau.organization_alias a
    where a.owner_id = auth.uid()
  ),
  open_offers as (
    select o.id, o.company
    from public.opportunity o
    left join public.opportunity_user ou
      on ou.opportunity_id = o.id and ou.user_id = auth.uid()
    where (ou.score is null or ou.score > 0)
      and (o.deadline is null or o.deadline >= current_date)
      and btrim(o.company) <> ''
      and exists (select 1 from keys)
  ),
  matched as (
    select c.company, k.organization_id
    from (select distinct company from open_offers) c
    join keys k on k.match_key = reseau.organization_match_key(c.company)
  )
  select o.id, po.person_id, org.id, org.name, po.relation_kind
  from matched m
  join open_offers o
    on o.company = m.company
  join reseau.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join reseau.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join reseau.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  order by o.id, po.person_id;
$$;
revoke all on function public.reseau_network_opportunities() from public, anon;
grant execute on function public.reseau_network_opportunities() to authenticated, service_role;

drop function if exists public.shell_bundle(timestamptz);
drop function if exists public.reseau_bundle();
drop function if exists public.reseau_network_hits();
create index if not exists opportunity_company_key_idx
  on public.opportunity (public.company_key(company))
  where expired_at is null;
drop index if exists public.opportunity_company_key_all_idx;

alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  reset work_mem;

update public.cv_line set proposal_error = 'closed' where proposal_error = 'paywall';
alter table public.cv_line drop constraint if exists cv_line_proposal_error_check;
alter table public.cv_line add constraint cv_line_proposal_error_check
  check (proposal_error is null or proposal_error in ('quota', 'cap', 'closed', 'error'));

notify pgrst, 'reload schema';
