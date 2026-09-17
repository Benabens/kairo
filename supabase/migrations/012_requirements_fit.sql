-- Verdict d'éligibilité (17/09/2026).
--
-- Une offre que Ben ne PEUT PAS faire (MSc exigé alors qu'il est en BA3,
-- 6 mois à temps plein pendant un semestre d'assistanat, néerlandais requis…)
-- remontait en tête des Échéances avec un score de 85. Le score dit « c'est
-- intéressant », il ne dit pas « tu es éligible ». Deux étapes, deux colonnes :
--
--   requirements            : exigences extraites de la description par un LLM
--                             local gratuit (scraper/requirements.py, claude-cli
--                             SEULEMENT), chaque exigence dure portant une
--                             citation VERBATIM vérifiée dans l'annonce ;
--                             jamais rien d'inventé, champ absent = null.
--   requirements_checked_at : reprise par lots (même rôle que
--                             deadline_llm_checked_at, migration 011).
--   fit_verdict             : 'bloquant' | 'ecart' | 'ok' — calculé SANS LLM
--                             (scraper/fit.py, déterministe, testé) en
--                             confrontant requirements au profil réel
--                             (scraper/me.yaml).
--   fit_gaps                : les critères d'ÉLIGIBILITÉ confrontés au profil
--                             [{exigence, statut acquis|partiel|manquant,
--                             citation, dur, bloquant, categorie, note}].
--   skill_gaps              : les ÉCARTS DE COMPÉTENCES (langages, domaines,
--                             outils, langues parlées, documents), même forme,
--                             purement informatifs : ne déclassent rien, ne
--                             masquent rien — la liste de ce qu'il y a à aller
--                             apprendre, avec la phrase exacte de l'annonce.
--
-- Aucune de ces colonnes ne touche `score` : le score mesure l'intérêt de
-- l'offre, l'éligibilité et les écarts sont des lectures à part.
--
-- Colonnes additives, nullables : aucune donnée existante n'est modifiée.

alter table opportunity add column if not exists requirements jsonb;
alter table opportunity add column if not exists requirements_checked_at timestamptz;
alter table opportunity add column if not exists fit_verdict text;
alter table opportunity add column if not exists fit_gaps jsonb;
alter table opportunity add column if not exists skill_gaps jsonb;

comment on column opportunity.requirements is
  'Exigences lues dans la description par requirements.py (LLM local) — chaque exigence dure est citée mot pour mot ; null = jamais analysée.';
comment on column opportunity.requirements_checked_at is
  'Dernière extraction des exigences (reprise par lots). NULL = jamais analysée.';
comment on column opportunity.fit_verdict is
  'Verdict d''éligibilité (administratif et calendaire seulement) calculé par fit.py contre me.yaml : bloquant | ok. Indépendant du score.';
comment on column opportunity.fit_gaps is
  'Critères d''éligibilité confrontés au profil : [{exigence, statut, citation, dur, bloquant, categorie, note}].';
comment on column opportunity.skill_gaps is
  'Écarts de compétences, informatifs (ne déclassent rien) : [{exigence, statut acquis|partiel|manquant, citation, dur, categorie, note}].';
