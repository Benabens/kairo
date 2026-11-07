-- 202 — Zones mondiales et badges vérifiés de l'Inbox (07/11/2026).
-- Additive pour les données. Les wrappers gardent les signatures publiques de la 199.

alter table public.profile
  add column if not exists worldwide boolean not null default false;

comment on column public.profile.worldwide is
  'Tous les pays sont envisagés avec visa à obtenir ; champ du rank-v7, par compte.';

-- Amazon Jobs impose un compte candidat. Garder la fonction 199 comme implémentation de repli.
alter function public.kairo_offer_platform(text, text) rename to kairo_offer_platform_201;

create function public.kairo_offer_platform(p_source text, p_url text)
returns text
language sql immutable
set search_path = pg_catalog, public
as $$
  select coalesce(
    public.kairo_offer_platform_201(p_source, p_url),
    case when lower(coalesce(substring(btrim(coalesce(p_url, '')) from '^[Hh][Tt][Tt][Pp][Ss]?://(?:[^/\\?#]*@)?([^/\\:?#@]+)'), ''))
              ~ '(^|\.)amazon\.jobs$' then 'amazon' end
  )
$$;

create or replace function public.kairo_account_required(p_platform text)
returns boolean
language sql immutable
set search_path = pg_catalog
as $$
  select coalesce(p_platform = any (array['amazon', 'workday', 'oracle', 'eightfold', 'icims', 'taleo']), false)
$$;

-- Enrichir la sortie 199 sans dupliquer son calcul :
-- - visa : fait du classement du compte (`rank_flags`) ;
-- - vidéo : seulement un champ requis réellement relevé dans le dossier de CETTE offre.
alter function public.inbox_standing(uuid[], date) rename to inbox_standing_201;

create function public.inbox_standing(p_ids uuid[], p_today date)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
as $$
with base as materialized (
  select public.inbox_standing_201(p_ids, p_today) as value
), badge as (
  select o.id,
         coalesce('geo:visa' = any (ou.rank_flags), false) as visa_required,
         coalesce((
           select bool_or(coalesce((f ->> 'required')::boolean, false) and f ->> 'expects' = 'video')
           from public.application a
           cross join lateral jsonb_array_elements(
             case when jsonb_typeof(a.dossier -> 'fields') = 'array' then a.dossier -> 'fields' else '[]'::jsonb end
           ) f
           where a.user_id = (select public.kairo_uid()) and a.opportunity_id = o.id
         ), false) as video_required
  from public.opportunity o
  left join public.opportunity_user ou
    on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())
  where o.id = any (p_ids)
)
select coalesce(jsonb_object_agg(
  b.id,
  coalesce(base.value -> b.id::text, '{}'::jsonb) || jsonb_build_object(
    'badges', jsonb_build_object('visaRequired', b.visa_required, 'videoRequired', b.video_required)
  )
), '{}'::jsonb)
from badge b cross join base
$$;

-- Un renommage conserve les dépendances par OID. Recréer les corps consommateurs les relie aux
-- nouvelles fonctions publiques (sinon inbox_view continuerait d'appeler `_201`).
do $$
declare definition text;
begin
  select replace(
    pg_get_functiondef('public.inbox_standing_201(uuid[],date)'::regprocedure),
    'public.kairo_offer_platform_201(', 'public.kairo_offer_platform('
  ) into definition;
  execute definition;
  select replace(
    pg_get_functiondef('public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure),
    'public.inbox_standing_201(', 'public.inbox_standing('
  ) into definition;
  execute definition;
  select replace(
    pg_get_functiondef('public.inbox_queue(date,integer,text,text,text,text,integer,boolean,text[])'::regprocedure),
    'public.inbox_standing_201(', 'public.inbox_standing('
  ) into definition;
  execute definition;
end
$$;

revoke all on function public.kairo_offer_platform(text, text) from public, anon;
grant execute on function public.kairo_offer_platform(text, text) to authenticated, service_role;
revoke all on function public.inbox_standing(uuid[], date) from public, anon;
grant execute on function public.inbox_standing(uuid[], date) to authenticated, service_role;
