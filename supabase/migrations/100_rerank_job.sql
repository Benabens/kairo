-- =============================================================================
-- 100 — Recalcul du classement à la demande : le job `rerank` (13/10/2026).
--       Contrat : docs/RANKING.md § 7.
--
-- ADDITIVE et compatible avec le code en prod (qui n'enfile jamais ce type).
--
-- Un compte change ce que son profil dit de sa mobilité, de ses langues ou de son niveau
-- d'études : son classement doit suivre sans attendre le scan du lendemain. L'app enfile
-- un job `rerank` (elle ne calcule rien) ; le worker toujours allumé (Railway) lance
-- `rerank.py` pour CE compte.
--
--   kind    'rerank'  s'ajoute aux types de `llm_job` ;
--   backend 'none'    s'ajoute aux backends : ce job n'appelle AUCUNE IA. Ni routage, ni
--                     quota, ni plafond de dépense ne le concernent, et il vaut pour tous
--                     les comptes, propriétaire compris.
--
-- `llm_job_enqueue` (032) : accepte `rerank` de n'importe quel compte et pose le backend
-- `none` ; tout le reste est repris tel quel. Un autre compte que le propriétaire n'enfile
-- toujours que ce qui lit et écrit pour LUI : `rescore` et `rerank`. Les exigences des
-- annonces d'un compte public sont enfilées par le worker (service_role), jamais par le
-- compte : c'est le worker qui décide de leur budget.
--
-- Un seul job ouvert par compte et par type (index de la 018) : dix changements de profil
-- d'affilée font un recalcul, pas dix. La cadence est bornée ICI (`rate_limit_hit`, 071,
-- action `rerank`), pas dans l'app : un compte qui appelle la RPC à la main ne fait pas
-- tourner le worker en boucle. Ce qu'un compte écrit dans le payload d'un `rerank` est
-- jeté, sauf sa raison : la relecture des faits du catalogue (`facts`) ne se demande que
-- par le worker.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/100_rerank_job_down.sql.
-- =============================================================================

alter table public.llm_job drop constraint if exists llm_job_kind_check;
alter table public.llm_job add constraint llm_job_kind_check
  check (kind in ('score','rescore','deadlines','requirements','apply_plan','rerank'));

alter table public.llm_job drop constraint if exists llm_job_backend_check;
alter table public.llm_job add constraint llm_job_backend_check
  check (backend in ('claude-cli','sdk','none'));

comment on column public.llm_job.backend is
  'Qui exécute : claude-cli (abonnement du propriétaire, son Mac), sdk (API facturée, Railway), none (aucune IA : recalcul du classement).';

-- Un job sans IA ne porte jamais un backend d'IA, et l'inverse : le worker ne vérifie ni
-- quota ni plafond pour `none`, il ne faut donc pas qu'un job d'IA puisse s'y glisser.
alter table public.llm_job drop constraint if exists llm_job_no_llm_check;
alter table public.llm_job add constraint llm_job_no_llm_check
  check ((kind = 'rerank') = (backend = 'none'));

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('rerank', 20, 3600, 'Recalcul du classement après un changement de profil')
on conflict (scope) do nothing;

create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.kairo_uid();
  v_job public.llm_job;
  v_marked public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_backend text;
  v_counted boolean := false;
begin
  if v_uid is null then
    raise exception 'llm_job_enqueue : session sans utilisateur';
  end if;
  if p_kind not in ('score','rescore','deadlines','requirements','apply_plan','rerank') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  v_backend := case
    when p_kind = 'rerank' then 'none'
    when v_uid = public.kairo_owner_id() then 'claude-cli'
    else 'sdk'
  end;
  -- Un autre compte ne demande que ce qui lit et écrit pour LUI : la notation de ses offres
  -- (`rescore`) et le recalcul de son classement (`rerank`). `score` note le fichier du scan
  -- du jour, ingéré ensuite au nom du propriétaire. Les passes sur le catalogue (échéances,
  -- exigences) et la préparation d'une candidature ne s'enfilent pas d'ici : le worker
  -- décide lui-même des exigences qu'il lit pour un compte, dans son quota.
  if v_uid <> public.kairo_owner_id() and p_kind not in ('rescore','rerank') then
    raise exception 'llm_job_enqueue : type de job réservé au propriétaire (%)', p_kind;
  end if;
  -- Estimation affichée dans Réglages : un changement de profil rend obsolètes
  -- toutes les notes DU COMPTE (hors offres écartées par ses règles).
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity_user ou
                    where ou.user_id = v_uid and ou.score is not null
                      and ou.rule_action is distinct from 'drop'))
      into v_payload;
  end if;
  select * into v_job from public.llm_job
   where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
   order by created_at limit 1;
  if found then
    if p_kind <> 'rerank' or v_job.status <> 'running' or v_job.payload ? 'again' then
      return v_job;
    end if;
    -- Le recalcul tourne déjà et le profil vient encore de changer : pas de second job (un
    -- seul ouvert), mais celui-ci est marqué « à refaire ». Le worker ne le dit terminé que
    -- si ce drapeau est absent (UPDATE conditionnel), sinon il le relance aussitôt. Une
    -- relance est un recalcul : elle compte dans la même cadence qu'un job neuf, sinon un
    -- compte qui rappelle la RPC à chaque passe ferait tourner le worker sans fin. Cadence
    -- dépassée : pas de relance, le scan suivant mettra le classement à jour.
    if auth.uid() is not null then
      if not (select allowed from public.rate_limit_hit('rerank')) then
        return v_job;
      end if;
      v_counted := true;
    end if;
    update public.llm_job set payload = payload || '{"again": true}'::jsonb
     where id = v_job.id and status = 'running'
    returning * into v_marked;
    if found then
      return v_marked;
    end if;
    -- Terminé entre la lecture et l'écriture : le drapeau n'a rien marqué, et un job fini ne
    -- sera jamais relancé. On en crée un neuf plus bas (déjà compté ci-dessus).
  end if;
  if p_kind = 'rerank' then
    v_payload := jsonb_strip_nulls(jsonb_build_object('reason', left(v_payload->>'reason', 40)));
    -- Compté seulement quand un job va naître ; un worker (sans session) n'est pas borné.
    if auth.uid() is not null and not v_counted
       and not (select allowed from public.rate_limit_hit('rerank')) then
      raise exception 'llm_job_enqueue : trop de recalculs demandés, le prochain scan mettra le classement à jour'
        using errcode = '54000';
    end if;
  end if;
  insert into public.llm_job (user_id, kind, payload, backend)
  values (v_uid, p_kind, v_payload, v_backend)
  on conflict (user_id, kind) where status in ('queued','waiting','running') do nothing
  returning * into v_job;
  if v_job.id is null then
    select * into v_job from public.llm_job
     where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
     order by created_at limit 1;
  end if;
  return v_job;
end
$$;
revoke all on function public.llm_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.llm_job_enqueue(text, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
