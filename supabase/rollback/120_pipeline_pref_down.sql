-- Retour arrière de la 120 (réglages du tableau du Pipeline). Les limites, colonnes repliées
-- et couloirs choisis sont perdus : chaque compte retrouve le tableau par défaut. Le code qui
-- les lit et les écrit (app/src/lib/pipeline-prefs.ts) tolère la table absente.
drop table if exists public.pipeline_pref;
