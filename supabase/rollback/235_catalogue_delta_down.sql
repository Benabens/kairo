-- Retour arrière de 235 : db.py relit chaque offre revue par le scan (la mémoire du scan voit la
-- fonction absente et ne saute plus rien) — comme avant, sans rien perdre : la mémoire ne porte
-- que des identifiants et des empreintes.
drop function if exists public.kairo_catalogue_delta(text[], bigint[], boolean[]);
drop function if exists public.kairo_xid_horizon();
notify pgrst, 'reload schema';
