-- Retour arrière de la 112 : les adresses de formulaire officiel données par les comptes.
-- Le code marche sans cette table (l'adresse de l'offre reste celle qu'on ouvre).
-- Les adresses saisies sont perdues : exporter d'abord si besoin.
--   copy (select * from public.application_official_form) to stdout with csv header;
drop table if exists public.application_official_form;
notify pgrst, 'reload schema';
