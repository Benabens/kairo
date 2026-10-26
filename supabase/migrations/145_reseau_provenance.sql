-- =============================================================================
-- 145 — Réseau : chaque lien porte sa preuve ; ce qu'un contact est pour toi ; liens
--       typés entre contacts. Fonction « Chemins vers une entreprise » (brief de Ben du
--       20/10/2026, docs/CHEMINS.md ; registre de preuves : vault « Réseau — registre de
--       preuves », règles 1 à 4).
--
--   reseau.person_organization
--     + source_kind   d'où vient le lien : saisie | note_capture | import_linkedin |
--                     import_google | import_vcard | profil. Posé par la base quand le
--                     code ne le donne pas (le code en prod n'en sait rien) : une
--                     citation → note_capture, sinon saisie. Les lignes existantes sont
--                     classées de la même façon.
--     + source_ref    la référence de l'import (son lot) ; obligatoire pour un import.
--     La base refuse un lien sans preuve : une note de la Capture sans sa citation, un
--     import sans son lot.
--
--   reseau.person
--     + tie_kind      ce que ce contact est pour toi, dit par toi seul : famille | ami |
--                     camarade | collegue | connaissance | de_nom (« tu ne le connais pas
--                     directement »). Vide = tu ne l'as pas dit (Kairo regarde alors les
--                     preuves : rencontre, échange, carnet).
--     + tie_label     tes mots (« sœur », « coloc de L3 »), 60 caractères.
--
--   reseau.person_link  (Personnes liées, déjà là depuis 013, aucune ligne en prod)
--     + kind          famille | ami | camarade | collegue | connaissance ; vide = à préciser ;
--     + source_kind   comme ci-dessus (défaut saisie) ; + evidence (citation) ; + updated_at ;
--     un contact n'est jamais lié à lui-même ; une paire n'est liée qu'une fois ;
--     les deux contacts appartiennent au compte (vérifié par la base).
--
-- Rien n'est déduit : aucune de ces colonnes ne se remplit d'après un nom, un lieu ou un
-- indice (règle du brief : une appartenance n'existe que posée par la personne).
--
-- ADDITIVE et compatible avec le code en prod (colonnes nouvelles, défauts posés par la
-- base ; le code déployé n'écrit ni `source_kind` ni `tie_*` ni `person_link`).
-- Rejouable. Retour arrière : supabase/rollback/145_reseau_provenance_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- person_organization : provenance
-- -----------------------------------------------------------------------------
alter table reseau.person_organization
  add column if not exists source_kind text,
  add column if not exists source_ref  text;

update reseau.person_organization
   set source_kind = case when nullif(btrim(evidence), '') is not null then 'note_capture' else 'saisie' end
 where source_kind is null;

create or replace function reseau.provenance_default() returns trigger
language plpgsql
set search_path = pg_catalog, reseau
as $$
begin
  if new.source_kind is null then
    new.source_kind := case when nullif(btrim(new.evidence), '') is not null then 'note_capture' else 'saisie' end;
  end if;
  return new;
end $$;

drop trigger if exists person_organization_provenance on reseau.person_organization;
create trigger person_organization_provenance before insert or update on reseau.person_organization
  for each row execute function reseau.provenance_default();

alter table reseau.person_organization alter column source_kind set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'person_organization_source_kind_check'
                 and conrelid = 'reseau.person_organization'::regclass) then
    alter table reseau.person_organization
      add constraint person_organization_source_kind_check
      check (source_kind in ('saisie', 'note_capture', 'import_linkedin', 'import_google', 'import_vcard', 'profil'));
  end if;
  -- Rien sans preuve : la note se cite, l'import se référence.
  if not exists (select 1 from pg_constraint where conname = 'person_organization_proof_check'
                 and conrelid = 'reseau.person_organization'::regclass) then
    alter table reseau.person_organization
      add constraint person_organization_proof_check
      check (
        (source_kind <> 'note_capture' or nullif(btrim(evidence), '') is not null)
        and (source_kind not like 'import\_%' or nullif(btrim(source_ref), '') is not null)
        and (source_ref is null or char_length(source_ref) <= 80)
      );
  end if;
end
$$;

comment on column reseau.person_organization.source_kind is
  'Preuve du lien (145) : saisie, note_capture (avec sa citation), import_* (avec son lot), profil.';

-- -----------------------------------------------------------------------------
-- person : ce que le contact est pour toi
-- -----------------------------------------------------------------------------
alter table reseau.person
  add column if not exists tie_kind  text,
  add column if not exists tie_label text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'person_tie_check' and conrelid = 'reseau.person'::regclass) then
    alter table reseau.person
      add constraint person_tie_check
      check (
        (tie_kind is null or tie_kind in ('famille', 'ami', 'camarade', 'collegue', 'connaissance', 'de_nom'))
        and (tie_label is null or (btrim(tie_label) <> '' and char_length(tie_label) <= 60))
      );
  end if;
end
$$;

comment on column reseau.person.tie_kind is
  'Ce que ce contact est pour toi, dit par toi seul (145) : famille, ami, camarade, collegue, connaissance, de_nom. Jamais déduit.';

-- -----------------------------------------------------------------------------
-- person_link : liens typés et prouvés entre deux contacts
-- -----------------------------------------------------------------------------
alter table reseau.person_link
  add column if not exists kind        text,
  add column if not exists source_kind text not null default 'saisie',
  add column if not exists evidence    text,
  add column if not exists updated_at  timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'person_link_shape_check' and conrelid = 'reseau.person_link'::regclass) then
    alter table reseau.person_link
      add constraint person_link_shape_check
      check (
        person_a <> person_b
        and (kind is null or kind in ('famille', 'ami', 'camarade', 'collegue', 'connaissance'))
        and source_kind in ('saisie', 'note_capture', 'import_linkedin', 'import_google', 'import_vcard', 'profil')
        and (source_kind <> 'note_capture' or nullif(btrim(evidence), '') is not null)
        and (how is null or char_length(how) <= 120)
        and (evidence is null or char_length(evidence) <= 400)
      );
  end if;
end
$$;

-- Une paire n'est liée qu'une fois, dans un sens ou dans l'autre.
create unique index if not exists person_link_pair_idx
  on reseau.person_link (owner_id, least(person_a, person_b), greatest(person_a, person_b));

-- Les deux contacts sont ceux du compte (une clé étrangère ne regarde pas le propriétaire).
create or replace function reseau.person_link_guard() returns trigger
language plpgsql
set search_path = pg_catalog, reseau
as $$
begin
  -- Un contact lié à lui-même : c'est la contrainte de forme qui le refuse.
  if new.person_a <> new.person_b
     and (select count(*) from reseau.person p where p.id in (new.person_a, new.person_b) and p.owner_id = new.owner_id) <> 2 then
    raise exception 'person_link : contact inconnu' using errcode = '23503';
  end if;
  new.how := nullif(btrim(new.how), '');
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists person_link_guard on reseau.person_link;
create trigger person_link_guard before insert or update on reseau.person_link
  for each row execute function reseau.person_link_guard();

comment on column reseau.person_link.kind is
  'Type du lien entre deux contacts (145) : famille, ami, camarade, collegue, connaissance ; vide = à préciser. Jamais déduit d''un nom.';

notify pgrst, 'reload schema';
