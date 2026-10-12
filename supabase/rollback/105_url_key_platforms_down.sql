-- Retour arrière de la 105 : le rapprochement de l'ingestion par clé d'annonce, et les règles
-- de clé des plateformes de l'étape B. Pour retrouver la règle d'avant, rejouer la définition
-- de `kairo_url_key` de la migration 096 puis recalculer :
--     update public.opportunity set url = url where url is not null;
drop function if exists public.kairo_catalogue_by_url(text[]);
notify pgrst, 'reload schema';
