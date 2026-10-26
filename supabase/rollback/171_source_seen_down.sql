-- Retour arrière de 171_source_seen.sql : la mémoire des annonces lues et écartées.
-- Sans elle, les boards `params.needs_memory` (Meta) ne sont plus lus ; rien d'autre ne change.
drop table if exists public.source_seen;
