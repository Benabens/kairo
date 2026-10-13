-- =============================================================================
-- 117 — Réseau : un lien contact ↔ organisation peut rester « à préciser »
--       (13/10/2026, second retour de Ben sur la Capture).
--
-- ADDITIVE (une contrainte relâchée) et compatible avec le code en prod, qui écrit
-- toujours un type.
--
-- Avant : `reseau.person_organization.relation_kind` était obligatoire, et la Capture
-- refusait de créer la fiche tant que la personne n'avait pas choisi le lien avec chaque
-- organisation (« Précise le lien avec … »). Or une note peut citer une organisation sans
-- dire le lien ; inventer « y travaille » serait faux, et bloquer la fiche fait perdre la
-- note. Désormais le lien s'enregistre sans type — colonne VIDE = « à préciser » — et se
-- précise plus tard : dans la fiche (le sélecteur du lien), ou par une note suivante qui
-- le dit (la Capture propose alors « à préciser → y travaille » sur CE lien, sans doublon).
--
--   relation_kind  null    = à préciser. Jamais lu comme « current » : l'app le rend tel
--                            quel (`relationFromDb`), les fonctions SQL aussi.
--   défaut 'current'       inchangé pour une insertion qui omet la colonne (personne ne le
--                            fait plus : l'app envoie toujours le type, ou null).
--   contrainte de valeur   inchangée : un type renseigné reste l'un des quatre.
--
-- Les fonctions qui rendent les liens (`reseau_contacts_for_opportunity_v2`,
-- `reseau_network_opportunities`) ne filtrent pas sur le type : un lien à préciser y
-- apparaît, type vide, rangé avec les liens indirects (l'app le passe derrière eux). Celle
-- des seuls postes actuels (`reseau_contacts_for_opportunity`, compteurs) ne le compte pas :
-- il n'est pas un poste, et l'app ne le prend jamais pour le poste principal.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/117_reseau_link_unset_down.sql.
-- =============================================================================

alter table reseau.person_organization alter column relation_kind drop not null;

comment on column reseau.person_organization.relation_kind is
  'Type du lien : current, intern, past, knows_someone — ou vide : « à préciser » (117), la note ne le disait pas.';

notify pgrst, 'reload schema';
