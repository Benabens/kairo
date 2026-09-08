-- Empreinte de la stratégie ayant produit une note. Une note calculée avec un
-- ancien profil/prompt/modèle n'est plus réutilisée silencieusement.
alter table opportunity add column if not exists score_version text;

create index if not exists opportunity_score_version_idx
  on opportunity (score_version);
