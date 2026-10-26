-- Retour arrière de la 145 (provenance des liens, ce qu'un contact est pour toi, liens typés).
-- Perdus : la provenance des liens, ce que tu as dit de chaque contact (tie_*), le type et la
-- citation des Personnes liées. Le code qui les lit tolère les colonnes absentes.
drop trigger if exists person_organization_provenance on reseau.person_organization;
drop trigger if exists person_link_guard on reseau.person_link;
drop function if exists reseau.provenance_default();
drop function if exists reseau.person_link_guard();
drop index if exists reseau.person_link_pair_idx;
alter table reseau.person_organization drop constraint if exists person_organization_source_kind_check;
alter table reseau.person_organization drop constraint if exists person_organization_proof_check;
alter table reseau.person_organization drop column if exists source_kind, drop column if exists source_ref;
alter table reseau.person drop constraint if exists person_tie_check;
alter table reseau.person drop column if exists tie_kind, drop column if exists tie_label;
alter table reseau.person_link drop constraint if exists person_link_shape_check;
alter table reseau.person_link drop column if exists kind, drop column if exists source_kind,
  drop column if exists evidence, drop column if exists updated_at;
notify pgrst, 'reload schema';
