-- =============================================================================
-- 021 — Trame : groupes éditables (PROPOSITION, à appliquer par Cowork/Ben)
--
-- Décision de Ben du 28/09/2026 : les groupes de la sidebar deviennent des
-- groupes que Ben crée, renomme, supprime, et dans lesquels il ajoute ou
-- retire des contacts. Les groupes calculés par organisation restent un filtre
-- distinct de la liste (« Organisations »), ils ne vivent pas en base.
--
--   trame.person_group          un groupe : nom (unique par propriétaire,
--                               insensible à la casse), teinte, position
--   trame.person_group_member   appartenance contact ↔ groupe (unique)
--
-- Strictement ADDITIVE : deux tables nouvelles, aucune table existante touchée,
-- aucune donnée modifiée. Idempotente : ré-exécutable. RLS propriétaire en
-- `(select auth.uid())` comme la 020. Kairo (`public`) n'est pas concerné.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- person_group
-- -----------------------------------------------------------------------------
create table if not exists trame.person_group (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  -- teinte du point dans la sidebar (tokens --cyan, --green, --amber, --coral, --violet)
  tone       text not null default 'cyan' check (tone in ('cyan', 'green', 'amber', 'coral', 'violet')),
  position   int  not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists person_group_owner_idx on trame.person_group (owner_id, position, created_at);
create unique index if not exists person_group_owner_name_idx on trame.person_group (owner_id, lower(btrim(name)));
drop trigger if exists person_group_set_updated_at on trame.person_group;
create trigger person_group_set_updated_at before update on trame.person_group
  for each row execute function trame.set_updated_at();

-- -----------------------------------------------------------------------------
-- person_group_member
-- -----------------------------------------------------------------------------
create table if not exists trame.person_group_member (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  group_id   uuid not null references trame.person_group (id) on delete cascade,
  person_id  uuid not null references trame.person (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (group_id, person_id)   -- couvre aussi la FK group_id (colonne de tête)
);
create index if not exists person_group_member_owner_idx  on trame.person_group_member (owner_id);
create index if not exists person_group_member_person_idx on trame.person_group_member (person_id);

-- -----------------------------------------------------------------------------
-- RLS — propriétaire, auth.uid() évalué une fois par requête (comme la 020)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['person_group', 'person_group_member'] loop
    execute format('alter table trame.%I enable row level security;', t);
    execute format('drop policy if exists %I on trame.%I;', t || '_owner_all', t);
    execute format($f$
      create policy %I on trame.%I
        for all to authenticated
        using (owner_id = (select auth.uid()))
        with check (owner_id = (select auth.uid()));
    $f$, t || '_owner_all', t);
  end loop;
end
$$;

-- Droits : authentifié (Ben, via RLS) et service_role. Rien pour anon.
grant select, insert, update, delete on trame.person_group, trame.person_group_member to authenticated, service_role;
revoke all on trame.person_group, trame.person_group_member from anon;
