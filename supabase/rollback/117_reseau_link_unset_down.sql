-- Retour arrière de la migration 117 (lien « à préciser »). Rejouable.
--
-- PERTE : les liens enregistrés sans type sont SUPPRIMÉS — l'app d'avant la 117 ne sait pas
-- les représenter, et leur prêter un type (« y travaille ») serait inventer. Le contact et
-- l'organisation restent ; seul le lien entre eux disparaît (la note d'origine reste dans
-- les interactions du contact).
-- À n'exécuter qu'après le retour arrière de l'app : sinon chaque fiche créée avec un lien
-- que la note ne dit pas échoue à l'enregistrement.

delete from reseau.person_organization where relation_kind is null;

alter table reseau.person_organization alter column relation_kind set not null;

comment on column reseau.person_organization.relation_kind is null;

notify pgrst, 'reload schema';
