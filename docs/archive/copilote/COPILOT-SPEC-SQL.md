# Copilote — annexe SQL : migrations proposées 080-086 (06/10/2026, revues le 07/10)

Annexe de `docs/COPILOT-SPEC.md` (§ 6). **Rien ici n'est appliqué, nulle part**, et rien n'est
dans `supabase/migrations/` : ce sont des propositions à reprendre par la session qui codera,
puis à envoyer à Cowork (règle « base de prod » de `CLAUDE.md`).

## Ce qui a été éprouvé

Le 06/10/2026, sur un Postgres 17 local jetable (port 54347, effacé ensuite) monté dans cet
ordre : stub `auth` + stub `storage`, migrations **001 → 036** de la branche `tenancy`
(état final du chantier 1), **050-051** de la branche `apply-cloud`, puis **080 → 085**
ci-dessous. Les six s'appliquent, se rejouent une seconde fois sans erreur (idempotentes), et
le script d'épreuve en fin d'annexe passe : 39 refus attendus, chacun pour la bonne raison
(message relevé un par un), sous les rôles `authenticated` (deux comptes, vrais claims),
`service_role` et `anon`.

**Revue du 07/10** (choix du labo de Ben, spec § 9) : 082 gagne la table `answer_learning`
(« ne plus demander pour ce type de champ »), 084 la colonne `reviewed` et le compteur
`sent_unreviewed` de la vue (ce qui part « à vérifier » sans relecture). Le tout a été remonté
sur une base neuve et rejoué : **42 refus attendus**, tous pour la bonne raison.

**Seconde revue du 07/10** (réponse de Ben à Q1 : l'envoi auto devient un réglage, spec § 9.6) :
nouvelle migration **086** — le réglage `copilot_autosend`, le journal `copilot_autosend_event`,
la garde `copilot_autosend_arm` / `_fire` / `_cancel`, et `copilot_mark_submitted` qui note
qui a cliqué. Remontée sur une base neuve avec les six autres et rejouée : **55 refus
attendus**, tous pour la bonne raison, plus le journal relu (3 armements, 5 refus chacun
pour sa raison, 2 annulations, 1 seul clic).

**Troisième revue du 07/10** (Q7 tranchée) : aucun changement de schéma. Seul le commentaire
de la 083 est mis à jour — les deux règles de Ben (« informations exactes », « politique de
confidentialité lue ») s'enregistrent dans `attestation_choice`, sous son jeton.

**Quatrième revue du 07/10, au soir** (Q7 élargie, Q19 tranchée) : la 083 gagne un dixième type,
`data_processing` (le consentement au traitement des données), et `attestation_wording` une
colonne `checked_means` — le sens de la case : cochée, elle vaut accord ou refus. Le script
enregistre les dix règles de Ben sous son jeton. Le tout remonté sur une base neuve et
rejoué : **56 refus attendus**, tous pour la bonne raison ; dix règles pour Ben, aucune pour
l'autre compte.

| Garantie | Preuve (bloc du script) |
|---|---|
| Un second compte ne lit ni n'écrit rien du premier : remplissages, lots, tâches, mémoire, historique, alias, attestations, mesure, e-mails | 1, 4, 5 |
| `anon` n'a accès à aucune table, aucune vue, aucune fonction | fin |
| Le compte et l'état initial d'un remplissage sont posés par la base, pas par le client | 1 |
| Un seul remplissage vivant par candidature ; un remplissage terminé ne repart pas | 1, 3 |
| « Envoyée » ne s'écrit que par `copilot_mark_submitted` : remplissage, candidature, parcours (`sent`, source `copilot`) et journal changent ensemble ; rejouable sans doublon | 1, 3 |
| Routage du cerveau posé par la base : propriétaire → `claude-cli`, tout autre compte → `sdk` ; l'inverse est refusé même en `service_role` | 2 |
| Un compte n'écrit pas dans la file et ne prend pas de tâche ; un worker ne prend que les tâches de son backend | 2 |
| La mémoire des réponses ne s'écrit que sous le jeton de la personne (un worker la lit, ne l'écrit pas) | 4 |
| Une correction garde la valeur d'avant (historique) ; un compteur d'usage ne crée pas de version | 4 |
| Droit au travail : portée « pays » obligatoire ; sensible ouverte : jamais de valeur en base | 4 |
| Aucun choix d'attestation pour une case inclassable ; les choix ne s'écrivent que sous le jeton de la personne | 4 |
| Dix types de case, dix règles possibles ; le sens d'une case rangée est « accord » ou « refus », rien d'autre ; un compte sans ligne n'a aucune règle (rien n'est coché pour lui) | 4 |
| La préférence d'apprentissage par type de champ ne s'écrit que sous le jeton de la personne ; « demander » n'est pas une valeur, c'est l'absence de ligne | 4 |
| La mesure ne se réécrit pas ; elle ne contient aucune valeur | 5 |
| La mesure compte les champs « à vérifier » partis sans relecture (relu = non, ou inconnu) | 5 |
| Un e-mail qui change le parcours porte sa citation ; un message n'entre pas deux fois ; la personne rattache mais ne réécrit pas la preuve | 5 |
| **Envoi auto** : éteint tant qu'aucune ligne n'existe ; pas d'activation sans avertissement accepté ni adaptateur choisi ; jamais sur l'adaptateur générique ; le réglage ne s'écrit que sous le jeton de la personne | 6 |
| Un champ « à vérifier » dans le dossier, un captcha, une attestation sans règle, une entreprise exclue, le plafond du jour : pas d'armement, raison journalisée, et le remplissage reste manuel pour de bon | 6 |
| Le compte à rebours est tenu par la base : un feu vert demandé avant son terme est refusé ; le journal ne s'écrit ni ne se réécrit à la main | 6 |
| Annuler, ou couper le réglage pendant le compte à rebours, empêche le clic — et il ne repart pas quand on rallume | 6 |
| Un seul feu vert par remplissage ; la base note elle-même qui a cliqué (`sent_by`), le parcours le dit | 6 |
| Supprimer un compte efface tout en cascade | fin |

Non éprouvé ici (à faire par la session qui code) : la vitesse sous RLS avec un vrai jeton
(règle « mesure de vitesse »), le comportement sous PostgREST (`tests/pg/rest.sh` de la branche
`tenancy`), et la reprise d'une tâche dont le worker est mort (logique écrite, pas de test
d'horloge).

## Dépendances et ordre

- **Après** 030-036 (tenancy : `user_id`, `kairo_owner_id()`, déclencheurs d'héritage) — les
  six en dépendent.
- 050-051 (kpub-apply) ne sont pas requises par ces tables ; le copilote *utilise* leur profil
  candidat et leurs compartiments de stockage (spec § 6.6).
- 080 avant 081, 084 et 086. 082, 083, 085 sont indépendantes entre elles.
- 086 redéfinit `copilot_mark_submitted` (créée par 080) : l'appliquer après elle.
- Seul objet existant touché : la contrainte `application_event_source_check` (085), qui
  accepte une valeur de plus. Tout le reste est additif.

## 080_copilot_run.sql

```sql
-- =============================================================================
-- 080 — Copilote : lots et remplissages (PROPOSÉE, jamais appliquée).
--
-- Un REMPLISSAGE (copilot_run) = le copilote à l'œuvre sur UN formulaire pour UNE
-- candidature, de l'ouverture de l'onglet à la confirmation ou à l'abandon. Un LOT
-- (copilot_batch) = plusieurs remplissages lancés ensemble (un groupe d'onglets).
-- L'état vit ICI, pas dans le navigateur : Chrome fermé ou batterie vide, le lot se
-- reprend. Les réponses, elles, restent dans application.dossier (une seule source).
--
-- Suppose : tenancy (030-036) appliquée. Additive.
-- Retour arrière : drop function copilot_mark_submitted, copilot_run_guard ;
--                  drop table copilot_run, copilot_batch.
-- =============================================================================
create table if not exists public.copilot_batch (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label      text check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index if not exists copilot_batch_user_idx on public.copilot_batch (user_id, created_at desc);

create table if not exists public.copilot_run (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  batch_id       uuid references public.copilot_batch(id) on delete set null,
  application_id uuid not null references public.application(id) on delete cascade,
  position       int  not null default 0,
  state          text not null default 'queued' check (state in (
                   'queued',       -- créé, onglet pas encore ouvert
                   'opening',      -- onglet ouvert, formulaire pas encore reconnu
                   'reading',      -- relevé du formulaire (ou de l'étape) en cours
                   'resolving',    -- le cerveau prépare les réponses de cette étape
                   'filling',      -- écriture dans la page
                   'review',       -- rempli : à la personne de relire et d'envoyer
                   'unconfirmed',  -- elle a cliqué sur Envoyer, confirmation pas (encore) vue
                   'submitted',    -- confirmation vue : terminal
                   'blocked',      -- en attente d'elle (connexion…) ou impossible : voir blocked_reason
                   'interrupted',  -- onglet ou Chrome fermé en route : reprenable
                   'abandoned')),  -- fermé par elle : terminal
  blocked_reason text check (blocked_reason in (
                   'login_required','posting_closed','no_form','needs_permission','unsupported','error')),
  provider       text check (provider in ('greenhouse','lever','ashby','workday','smartrecruiters','generic')),
  -- Adresse RÉELLE du formulaire, découverte à l'arrivée (une annonce LinkedIn mène ailleurs).
  form_url       text check (form_url is null or (form_url ~ '^https://' and char_length(form_url) <= 2048)),
  step_index     int  not null default 0 check (step_index >= 0),
  step_count     int  check (step_count is null or step_count between 1 and 30),
  -- Dernier relevé : STRUCTURE seulement (libellés, natures, options, requis) — jamais une valeur.
  survey         jsonb check (survey is null or octet_length(survey::text) <= 524288),
  -- {fields, filled, to_check, unknown} : ce que le lot affiche sans relire le dossier.
  counts         jsonb check (counts is null or octet_length(counts::text) <= 2048),
  -- {install, version, input: 'dom'|'cdp'} : quelle extension tient ce remplissage.
  client         jsonb check (client is null or octet_length(client::text) <= 2048),
  heartbeat_at   timestamptz,
  submit_clicked_at timestamptz,
  submitted_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((state = 'blocked') = (blocked_reason is not null))
);
create index if not exists copilot_run_user_idx  on public.copilot_run (user_id, created_at desc);
create index if not exists copilot_run_batch_idx on public.copilot_run (batch_id, position);
-- Un seul remplissage vivant par candidature (deux onglets sur la même offre : le second est refusé).
create unique index if not exists copilot_run_one_live on public.copilot_run (application_id)
  where state not in ('submitted','abandoned');

comment on table public.copilot_run is
  'Remplissage d''un formulaire par le copilote, pour une candidature. Aucune réponse ici : elles sont dans application.dossier.';

alter table public.copilot_batch enable row level security;
alter table public.copilot_run   enable row level security;
drop policy if exists copilot_batch_own on public.copilot_batch;
drop policy if exists copilot_run_own   on public.copilot_run;
create policy copilot_batch_own on public.copilot_batch for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy copilot_run_own on public.copilot_run for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.copilot_batch, public.copilot_run from public, anon;
grant select, insert, update, delete on public.copilot_batch, public.copilot_run to authenticated;
grant all on public.copilot_batch, public.copilot_run to service_role;

-- ---------------------------------------------------------------------------
-- Garde. SECURITY INVOKER : la candidature et le lot sont lus sous la RLS de
-- l'appelant — s'il ne les voit pas, ils n'existent pas pour lui.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_run_guard() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.user_id := v_uid;
      new.state := 'queued';
      new.blocked_reason := null;
      new.submit_clicked_at := null;
      new.submitted_at := null;
    end if;
    if not exists (select 1 from public.application a
                    where a.id = new.application_id and a.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Candidature introuvable.';
    end if;
    if new.batch_id is not null and not exists (
         select 1 from public.copilot_batch b
          where b.id = new.batch_id and b.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Lot introuvable.';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id
     or new.application_id is distinct from old.application_id then
    raise exception using errcode = 'P0001',
      message = 'Un remplissage ne change ni de compte ni de candidature.';
  end if;
  if old.state in ('submitted','abandoned') and new.state is distinct from old.state then
    raise exception using errcode = 'P0001', message = 'Ce remplissage est terminé.';
  end if;
  -- « Envoyée » ne s'écrit que par copilot_mark_submitted (candidature, parcours et
  -- remplissage changent ensemble, ou pas du tout).
  if new.state = 'submitted' and old.state <> 'submitted'
     and coalesce(current_setting('kairo.copilot_submit', true), '') <> '1' then
    raise exception using errcode = 'P0001',
      message = 'Passe par copilot_mark_submitted pour marquer une candidature envoyée.';
  end if;
  return new;
end $$;
revoke all on function public.copilot_run_guard() from public, anon;

drop trigger if exists copilot_run_guard on public.copilot_run;
create trigger copilot_run_guard before insert or update on public.copilot_run
  for each row execute function public.copilot_run_guard();

-- ---------------------------------------------------------------------------
-- La personne a envoyé, la confirmation est vue : remplissage, candidature, parcours
-- et journal changent dans la même transaction. Rejouable sans effet.
-- SECURITY INVOKER : tout passe par la RLS de l'appelant.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_mark_submitted(p_run uuid, p_note text default null)
returns public.copilot_run
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_run public.copilot_run;
  v_now timestamptz := now();
begin
  select * into v_run from public.copilot_run where id = p_run for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  if v_run.state = 'submitted' then
    return v_run;
  end if;
  if v_run.state not in ('review','unconfirmed') then
    raise exception using errcode = 'P0001',
      message = 'Ce remplissage n''en est pas à l''envoi.';
  end if;
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run
     set state = 'submitted', submitted_at = v_now,
         submit_clicked_at = coalesce(submit_clicked_at, v_now)
   where id = p_run
   returning * into v_run;
  perform set_config('kairo.copilot_submit', '', true);
  update public.application
     set status = 'applied', applied_at = (v_now at time zone 'UTC')::date,
         apply_status = 'submitted', submitted_at = v_now, apply_error = null,
         current_step = 'sent', next_action = 'Relancer dans 10 jours',
         next_due_at = v_now + interval '10 days', updated_at = v_now
   where id = v_run.application_id;
  insert into public.application_event (application_id, step, occurred_at, source, note)
  values (v_run.application_id, 'sent', v_now, 'copilot',
          left(coalesce(p_note, 'Envoyée par toi, formulaire rempli avec le copilote'), 300));
  insert into public.activity (application_id, type, content)
  values (v_run.application_id, 'status_change', 'Candidature envoyée (copilote)');
  return v_run;
end $$;
revoke all on function public.copilot_mark_submitted(uuid, text) from public, anon;
grant execute on function public.copilot_mark_submitted(uuid, text) to authenticated, service_role;
```

## 081_copilot_task.sql

```sql
-- =============================================================================
-- 081 — Copilote : file du cerveau (PROPOSÉE, jamais appliquée).
--
-- L'extension ne décide d'aucune réponse et Vercel n'appelle aucun modèle : elle
-- dépose une TÂCHE (le relevé d'une étape), un worker la prend et écrit les champs
-- dans application.dossier. Même règle de routage que llm_job (docs/LLM-ROUTING.md) :
-- propriétaire → claude-cli sur son Mac, tout autre compte → sdk. Le backend est posé
-- par la base, jamais par le client.
--
-- Pourquoi pas llm_job : son index unique (user_id, kind) interdit deux travaux
-- ouverts du même type — un lot de 9 onglets en ouvre 9 — et son worker passe toutes
-- les 30 minutes ; ici la personne attend devant l'onglet.
--
-- Suppose : 080. Additive. Retour arrière : drop des 3 fonctions puis de la table.
-- =============================================================================
create table if not exists public.copilot_task (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  run_id       uuid not null references public.copilot_run(id) on delete cascade,
  -- resolve : relevé d'une étape → champs du dossier (règles, mémoire, puis modèle pour le reste)
  -- draft   : rédiger UNE réponse ouverte à partir de la banque de réponses et du parcours
  kind         text not null check (kind in ('resolve','draft')),
  backend      text not null check (backend in ('claude-cli','sdk')),
  status       text not null default 'queued'
               check (status in ('queued','running','done','failed','waiting')),
  -- Entrée : structure du relevé et clés visées. JAMAIS une réponse, jamais un sensible.
  input        jsonb not null check (jsonb_typeof(input) = 'object'
                                     and octet_length(input::text) <= 262144),
  -- Sortie : résumé chiffré ({resolved, from_memory, from_llm, unknown, cost_usd}).
  -- Les réponses vont dans application.dossier, nulle part ailleurs.
  result       jsonb,
  attempts     int not null default 0,
  message      text,
  worker       text,
  heartbeat_at timestamptz,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists copilot_task_pick_idx on public.copilot_task (backend, status, created_at);
create index if not exists copilot_task_user_idx on public.copilot_task (user_id, created_at desc);
create index if not exists copilot_task_run_idx  on public.copilot_task (run_id, created_at desc);
-- Une seule résolution ouverte par remplissage (l'étape suivante attend la fin de la précédente).
create unique index if not exists copilot_task_one_resolve on public.copilot_task (run_id)
  where kind = 'resolve' and status in ('queued','running','waiting');

alter table public.copilot_task enable row level security;
drop policy if exists copilot_task_self_select on public.copilot_task;
create policy copilot_task_self_select on public.copilot_task for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.copilot_task from public, anon, authenticated;
grant select on public.copilot_task to authenticated;   -- écrire : copilot_task_enqueue seulement
grant all on public.copilot_task to service_role;

-- Plafond anti-abus (tous plans) : tâches par compte sur 24 h glissantes. Le quota du
-- plan (dossiers / mois, plans.py) est vérifié par le worker AVANT tout appel payant.
create or replace function public.copilot_task_daily_cap() returns int
language sql immutable as $$ select 300 $$;

-- Garde de routage, quel que soit le rôle qui écrit (même garde que llm_job, 032).
create or replace function public.copilot_task_backend_guard() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.backend = 'claude-cli' and new.user_id is distinct from public.kairo_owner_id() then
    raise exception 'copilot_task : le backend claude-cli est réservé au propriétaire';
  end if;
  if new.backend = 'sdk' and new.user_id = public.kairo_owner_id() then
    raise exception 'copilot_task : le propriétaire ne passe jamais par un backend facturé';
  end if;
  return new;
end $$;
revoke all on function public.copilot_task_backend_guard() from public, anon;
drop trigger if exists copilot_task_backend_guard on public.copilot_task;
create trigger copilot_task_backend_guard before insert or update of backend, user_id
  on public.copilot_task for each row execute function public.copilot_task_backend_guard();

-- Dépôt d'une tâche par l'extension. SECURITY DEFINER : pose le compte et le backend
-- lui-même ; le remplissage doit appartenir à l'appelant.
create or replace function public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  if not exists (select 1 from public.copilot_run r
                  where r.id = p_run and r.user_id = v_uid
                    and r.state not in ('submitted','abandoned')) then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 81));
  if (select count(*) from public.copilot_task
       where user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.copilot_task_daily_cap() then
    raise exception using errcode = 'P0001',
      message = 'Trop de demandes aujourd''hui : réessaie demain.';
  end if;
  insert into public.copilot_task (user_id, run_id, kind, backend, input)
  values (v_uid, p_run, p_kind,
          case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
          p_input)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.copilot_task_enqueue(uuid, text, jsonb) from public, anon;
grant execute on function public.copilot_task_enqueue(uuid, text, jsonb) to authenticated;

-- Prise ATOMIQUE d'une tâche par un worker (service_role) : deux workers ne prennent
-- jamais la même. Une tâche « running » sans signe de vie depuis 2 min est reprise
-- (3 tentatives), puis abandonnée.
create or replace function public.copilot_task_claim(p_backend text, p_worker text)
returns setof public.copilot_task
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.copilot_task
     set status = 'failed', finished_at = now(),
         message = 'Abandonnée après 3 tentatives.'
   where backend = p_backend and status = 'running' and attempts >= 3
     and heartbeat_at < now() - interval '2 minutes';
  return query
  update public.copilot_task t
     set status = 'running', worker = p_worker, attempts = t.attempts + 1,
         started_at = coalesce(t.started_at, now()), heartbeat_at = now()
   where t.id = (
     select c.id from public.copilot_task c
      where c.backend = p_backend
        and (c.status = 'queued'
             or (c.status = 'running' and c.heartbeat_at < now() - interval '2 minutes'))
      order by c.created_at
      limit 1
      for update skip locked)
  returning t.*;
end $$;
revoke all on function public.copilot_task_claim(text, text) from public, anon, authenticated;
grant execute on function public.copilot_task_claim(text, text) to service_role;
```

## 082_answer_memory.sql

```sql
-- =============================================================================
-- 082 — Copilote : mémoire des réponses (PROPOSÉE, jamais appliquée).
--
-- answer_memory  : ce que la PERSONNE a répondu à une question (saisi, corrigé, ou
--                  brouillon accepté), rattaché à l'EMPREINTE de la question et à une
--                  PORTÉE. Réutilisé tel quel sur la même question.
-- answer_alias   : pour un fait du profil (école, majeure, pays…), le libellé d'option
--                  qui le représente dans une liste (« Swiss Federal Institute of
--                  Technology Lausanne (EPFL) »). Généralise mieux qu'une réponse.
-- answer_memory_version : chaque valeur remplacée, datée. Rien n'est jamais écrasé.
-- answer_learning : pour un TYPE de champ, « retenir sans demander » ou « ne jamais
--                  retenir ». Pas de ligne = poser la question à chaque fois (choix de
--                  Ben du 07/10 : une question à chaque correction, avec une case « ne
--                  plus demander pour ce type de champ »).
--
-- Invariants garantis par la base :
--   * la mémoire ne s'écrit QUE sous le jeton de la personne (service_role n'a pas le
--     droit d'écrire) : un worker, un modèle ou un script n'y « apprend » rien seul ;
--   * une question sensible OUVERTE n'a jamais de valeur ici (elle reste sur l'appareil) ;
--   * une valeur remplacée part dans l'historique avant d'être remplacée.
--
-- Suppose : tenancy. Additive. Retour arrière : drop des 4 tables et des 2 fonctions.
-- =============================================================================
create table if not exists public.answer_memory (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Empreinte de la question : sha256(libellé normalisé | nature | options normalisées triées), 24 hex.
  fingerprint   text not null check (fingerprint ~ '^[0-9a-f]{24}$'),
  -- '' = partout · 'country:US' = droit au travail dans ce pays · 'company:<slug>' = texte libre pour cette entreprise
  scope         text not null default ''
                check (scope = '' or scope ~ '^(country:[A-Z]{2}|company:[a-z0-9-]{1,64})$'),
  label         text not null check (char_length(label) between 1 and 600),
  qtype         text not null check (qtype in ('text','textarea','choice','multi','checkbox','date')),
  class         text not null default 'plain'
                check (class in ('plain','free_text','work_auth','eeo')),
  sensitive_open boolean not null default false,
  -- La réponse. NULL = sensible ouverte : seule l'EXISTENCE d'une réponse est connue ici.
  value         jsonb check (value is null or octet_length(value::text) <= 16384),
  origin        text not null check (origin in ('typed','corrected','accepted')),
  version       int  not null default 1,
  uses          int  not null default 0,
  last_used_at  timestamptz,
  learned_from  uuid references public.application(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, fingerprint, scope),
  check (not sensitive_open or value is null),
  check (class in ('work_auth','eeo') or not sensitive_open),
  -- Portées : le droit au travail dépend du pays ; un texte libre appartient à une entreprise.
  check (class <> 'work_auth' or scope like 'country:%'),
  check (class <> 'free_text' or scope like 'company:%')
);

create table if not exists public.answer_memory_version (
  id           bigint generated always as identity primary key,
  memory_id    uuid not null references public.answer_memory(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  version      int  not null,
  value        jsonb,
  origin       text not null,
  learned_from uuid,
  replaced_at  timestamptz not null default now(),
  unique (memory_id, version)
);
create index if not exists answer_memory_version_user_idx
  on public.answer_memory_version (user_id, replaced_at desc);

create table if not exists public.answer_alias (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Rôle du profil (planner.role_of) : school, major, education_level, country, city, languages…
  role         text not null check (role ~ '^[a-z_]{2,40}$'),
  label_norm   text not null check (char_length(label_norm) between 1 and 300),
  label        text not null check (char_length(label) between 1 and 300),
  learned_from uuid references public.application(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (user_id, role, label_norm)
);

create table if not exists public.answer_learning (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Type de champ, au sens de ce qui s'apprend :
  --   alias     liste liée à un fait du profil (école, majeure, niveau, pays, ville, langue)
  --   choice    question fermée ordinaire (« How did you hear about us? »)
  --   text      réponse courte
  --   free_text réponse rédigée
  --   work_auth droit au travail (par pays)
  --   eeo       question démographique fermée
  field_type text not null check (field_type in ('alias','choice','text','free_text','work_auth','eeo')),
  mode       text not null check (mode in ('always','never')),
  decided_at timestamptz not null default now(),
  primary key (user_id, field_type)
);

alter table public.answer_learning       enable row level security;
alter table public.answer_memory         enable row level security;
alter table public.answer_memory_version enable row level security;
alter table public.answer_alias          enable row level security;
drop policy if exists answer_memory_own         on public.answer_memory;
drop policy if exists answer_memory_version_own on public.answer_memory_version;
drop policy if exists answer_alias_own          on public.answer_alias;
drop policy if exists answer_learning_own       on public.answer_learning;
create policy answer_memory_own on public.answer_memory for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy answer_memory_version_own on public.answer_memory_version for select to authenticated
  using (user_id = (select auth.uid()));
create policy answer_alias_own on public.answer_alias for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy answer_learning_own on public.answer_learning for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.answer_memory, public.answer_memory_version, public.answer_alias,
  public.answer_learning from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.answer_memory, public.answer_alias,
  public.answer_learning to authenticated;
grant select on public.answer_memory_version to authenticated;
-- Les workers LISENT la mémoire (avec un user_id explicite) ; ils ne l'écrivent jamais.
grant select on public.answer_memory, public.answer_memory_version, public.answer_alias,
  public.answer_learning to service_role;

-- Historique : la valeur d'avant part dans answer_memory_version, la version monte.
-- SECURITY DEFINER pour l'insertion dans l'historique (personne n'a le droit d'y écrire).
create or replace function public.answer_memory_keep() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.fingerprint is distinct from old.fingerprint
     or new.scope is distinct from old.scope then
    raise exception using errcode = 'P0001',
      message = 'Une réponse mémorisée ne change ni de compte, ni de question, ni de portée.';
  end if;
  if new.value is distinct from old.value or new.sensitive_open is distinct from old.sensitive_open then
    insert into public.answer_memory_version (memory_id, user_id, version, value, origin, learned_from)
    values (old.id, old.user_id, old.version, old.value, old.origin, old.learned_from);
    new.version := old.version + 1;
    new.updated_at := now();
  else
    new.version := old.version;   -- un compteur d'usage ne crée pas de version
  end if;
  return new;
end $$;
revoke all on function public.answer_memory_keep() from public, anon, authenticated;
drop trigger if exists answer_memory_keep on public.answer_memory;
create trigger answer_memory_keep before update on public.answer_memory
  for each row execute function public.answer_memory_keep();

-- Le copilote a réutilisé cette réponse : compteur et date, sans créer de version.
create or replace function public.answer_memory_touch(p_ids uuid[]) returns int
language sql
security invoker
set search_path = public
as $$
  with hit as (
    update public.answer_memory
       set uses = uses + 1, last_used_at = now()
     where id = any(p_ids)
     returning 1)
  select count(*)::int from hit
$$;
revoke all on function public.answer_memory_touch(uuid[]) from public, anon;
grant execute on function public.answer_memory_touch(uuid[]) to authenticated;
```

## 083_attestation.sql

```sql
-- =============================================================================
-- 083 — Copilote : attestations (PROPOSÉE, jamais appliquée).
--
-- Règle de Ben : une case d'attestation légale n'est JAMAIS cochée d'office, seulement
-- selon un choix explicite enregistré PAR TYPE de case.
-- Son choix du 07/10 pour SON compte : « cocher pour moi » pour les dix types — dix
-- lignes écrites sous son jeton à la première ouverture du copilote. Pour tout autre
-- compte : aucune ligne, donc « me demander ». Il n'existe aucun chemin où l'absence de
-- ligne vaut accord.
--
--   attestation_choice  : le choix de la personne pour un type (« cocher » / « laisser »).
--                         Pas de ligne = lui demander à chaque fois. C'est le défaut.
--   attestation_wording : une formulation précise (empreinte) qu'ELLE a rangée dans un
--                         type, quand le code ne la reconnaissait pas. Une case n'est
--                         cochée que si son type est sur « cocher » ET qu'elle est
--                         reconnue par une règle écrite du code ou rangée ici par elle —
--                         jamais parce qu'un modèle « reconnaît » le type (Q7, 07/10).
--
-- Le type « other » (inconnu) n'a jamais de choix : une case qu'aucune règle ne reconnaît
-- se décide à la main, quel que soit le compte.
-- Suppose : tenancy. Additive. Retour arrière : drop des 2 tables.
-- =============================================================================
create table if not exists public.attestation_choice (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type       text not null check (type in (
               'truthfulness',     -- « je certifie que ces informations sont exactes »
               'privacy_notice',   -- « j'ai lu la politique de confidentialité »
               'data_processing',  -- « j'accepte le traitement de mes données pour cette candidature » (RGPD)
               'data_retention',   -- conserver mon dossier pour d'autres postes
               'talent_pool',      -- rejoindre le vivier / être recontacté
               'marketing',        -- recevoir des communications
               'background_check', -- accepter une vérification d'antécédents
               'criminal_record',  -- déclaration de casier
               'sanctions',        -- sanctions / contrôle des exportations
               'non_compete')),    -- absence de clause de non-concurrence
  choice     text not null check (choice in ('check','leave')),
  decided_at timestamptz not null default now(),
  primary key (user_id, type)
);

create table if not exists public.attestation_wording (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fingerprint  text not null check (fingerprint ~ '^[0-9a-f]{24}$'),
  label        text not null check (char_length(label) between 1 and 2000),
  type         text not null check (type in (
                 'truthfulness','privacy_notice','data_processing','data_retention','talent_pool','marketing',
                 'background_check','criminal_record','sanctions','non_compete','other')),
  -- Le SENS de la case : cochée, elle vaut accord (le cas courant) ou refus (« cochez pour ne
  -- pas recevoir… », « cochez si vous avez été condamné »). La règle applique l'accord, pas le geste.
  checked_means text not null default 'accept' check (checked_means in ('accept','refuse')),
  confirmed_at timestamptz not null default now(),
  primary key (user_id, fingerprint)
);

alter table public.attestation_choice  enable row level security;
alter table public.attestation_wording enable row level security;
drop policy if exists attestation_choice_own  on public.attestation_choice;
drop policy if exists attestation_wording_own on public.attestation_wording;
create policy attestation_choice_own on public.attestation_choice for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy attestation_wording_own on public.attestation_wording for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Comme la mémoire : écrit sous le jeton de la personne seulement, lu par les workers.
revoke all on public.attestation_choice, public.attestation_wording
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.attestation_choice, public.attestation_wording
  to authenticated;
grant select on public.attestation_choice, public.attestation_wording to service_role;
```

## 084_copilot_field_outcome.sql

```sql
-- =============================================================================
-- 084 — Copilote : ce qu'est devenu chaque champ (PROPOSÉE, jamais appliquée).
--
-- Une ligne par champ et par remplissage, écrite à la fin (envoi ou abandon). Sert UNE
-- mesure : « champs justes du premier coup » — par ATS, par pilote, par source.
-- AUCUNE valeur, AUCUNE empreinte de valeur (l'empreinte de « Yes » se devine) : des
-- booléens seulement. Vaut donc aussi pour les champs sensibles.
--
-- Suppose : 080. Additive. Retour arrière : drop view copilot_first_try ; drop table.
-- =============================================================================
create table if not exists public.copilot_field_outcome (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id       uuid not null references public.copilot_run(id) on delete cascade,
  field_key    text not null check (char_length(field_key) <= 200),
  provider     text,
  widget       text,          -- pilote utilisé : text, native_select, react_select, radio_group, phone_intl, file…
  qtype        text,
  class        text,          -- plain | free_text | work_auth | eeo | attestation
  source       text not null check (source in ('profile','memory','alias','rule','llm','page','none')),
  confidence   text check (confidence in ('high','medium','low')),
  required     boolean not null default false,
  written      boolean not null,   -- le copilote a écrit dans la page
  verified     boolean,            -- la relecture de la page montre la valeur voulue
  final_same   boolean,            -- à l'envoi : valeur finale = valeur proposée (null : jamais envoyé)
  final_empty  boolean,            -- à l'envoi : le champ est parti vide
  -- La personne a RELU ce champ avant l'envoi (« ok » dans le panneau, ou une correction).
  -- null : sans objet (champ sûr). Choix de Ben du 07/10 : un champ « à vérifier » est
  -- écrit dans la page ; on mesure donc ce qui part sans relecture.
  reviewed     boolean,
  corrected_in text check (corrected_in in ('panel','page')),
  created_at   timestamptz not null default now(),
  unique (run_id, field_key)
);
alter table public.copilot_field_outcome add column if not exists reviewed boolean;
create index if not exists copilot_field_outcome_user_idx
  on public.copilot_field_outcome (user_id, created_at desc);

alter table public.copilot_field_outcome enable row level security;
drop policy if exists copilot_field_outcome_own on public.copilot_field_outcome;
create policy copilot_field_outcome_own on public.copilot_field_outcome for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.copilot_field_outcome from public, anon, authenticated;
grant select, insert on public.copilot_field_outcome to authenticated;
grant all on public.copilot_field_outcome to service_role;

-- Champs justes du premier coup : parmi les champs partis NON VIDES dans une candidature
-- envoyée, part de ceux que le copilote avait écrits et que la personne n'a pas changés.
-- security_invoker : chacun ne voit que ses lignes.
create or replace view public.copilot_first_try
with (security_invoker = true) as
select o.user_id, o.provider, o.widget, o.source,
       count(*) filter (where o.final_empty is false)                              as sent_fields,
       count(*) filter (where o.final_empty is false and o.written and o.final_same) as right_first_time,
       count(*) filter (where o.final_empty is false and o.corrected_in is not null) as corrected,
       count(*) filter (where o.final_empty is false and not o.written)            as left_to_person,
       count(*) filter (where o.written and o.verified is false)                   as write_failed,
       -- « à vérifier » écrits par le copilote et partis sans que la personne les ait relus
       count(*) filter (where o.final_empty is false and o.written
                              and o.confidence in ('medium','low')
                              and o.reviewed is not true)                          as sent_unreviewed
  from public.copilot_field_outcome o
  join public.copilot_run r on r.id = o.run_id and r.state = 'submitted'
 group by 1, 2, 3, 4;
revoke all on public.copilot_first_try from public, anon;
grant select on public.copilot_first_try to authenticated, service_role;
```

## 085_mail_tracking.sql

```sql
-- =============================================================================
-- 085 — Suivi des réponses par e-mail (PROPOSÉE, jamais appliquée).
--
--   application_event.source : + 'copilot' (envoi constaté par le copilote).
--                              'email' existe déjà depuis la 022 (« phase 2 »).
--   mail_message : UN e-mail de suivi classé (accusé, refus, test, entretien, offre) et
--                  la candidature à laquelle il se rattache. Le CORPS n'est jamais
--                  gardé : domaine de l'expéditeur, objet, et la citation qui justifie
--                  le classement (vérifiée mot pour mot, sinon le classement est jeté).
--   mail_inbound : adresse de transfert d'un compte (voie sans accès à la boîte).
--
-- Suppose : tenancy. La contrainte relâchée est le seul changement d'un objet
-- existant (elle accepte une valeur de plus : compatible avec le code en prod).
-- Retour arrière : remettre la contrainte à 3 valeurs (après avoir requalifié les
-- lignes 'copilot' en 'runner') ; drop des 2 tables.
-- =============================================================================
alter table public.application_event drop constraint if exists application_event_source_check;
alter table public.application_event add constraint application_event_source_check
  check (source in ('manual','runner','email','copilot'));

create table if not exists public.mail_message (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  channel        text not null check (channel in ('gmail','forward')),
  -- Identifiant du message chez le fournisseur (Gmail : id ; transfert : Message-ID) : dédoublonnage.
  external_id    text not null check (char_length(external_id) between 1 and 400),
  received_at    timestamptz not null,
  sender_domain  text not null check (sender_domain ~ '^[a-z0-9.-]{3,253}$'),
  subject        text check (subject is null or char_length(subject) <= 300),
  category       text not null check (category in
                   ('ack','rejection','assessment','interview','scheduling','offer','other')),
  application_id uuid references public.application(id) on delete set null,
  -- auto : rattaché sans ambiguïté · proposed : à confirmer par la personne · manual : rattaché par elle · none
  match          text not null default 'none' check (match in ('auto','proposed','manual','none')),
  quote          text check (quote is null or char_length(quote) <= 400),
  due_at         timestamptz,
  link           text check (link is null or (link ~ '^https://' and char_length(link) <= 2048)),
  event_id       uuid references public.application_event(id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (user_id, channel, external_id),
  -- Un classement qui change le parcours porte sa preuve.
  check (category in ('ack','other') or quote is not null)
);
create index if not exists mail_message_user_idx on public.mail_message (user_id, received_at desc);
create index if not exists mail_message_app_idx  on public.mail_message (application_id, received_at desc);

create table if not exists public.mail_inbound (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  -- Partie locale de l'adresse de transfert (suivi+<token>@…) : secret d'adressage, pas un mot de passe.
  token       text not null unique check (token ~ '^[a-z0-9]{20,40}$'),
  verified_at timestamptz,
  created_at  timestamptz not null default now()
);

alter table public.mail_message enable row level security;
alter table public.mail_inbound enable row level security;
drop policy if exists mail_message_self_select on public.mail_message;
drop policy if exists mail_message_self_update on public.mail_message;
drop policy if exists mail_message_self_delete on public.mail_message;
drop policy if exists mail_inbound_self_select on public.mail_inbound;
create policy mail_message_self_select on public.mail_message for select to authenticated
  using (user_id = (select auth.uid()));
-- La personne rattache, corrige ou efface ; elle n'insère pas (workers seulement).
create policy mail_message_self_update on public.mail_message for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy mail_message_self_delete on public.mail_message for delete to authenticated
  using (user_id = (select auth.uid()));
create policy mail_inbound_self_select on public.mail_inbound for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.mail_message, public.mail_inbound from public, anon, authenticated;
grant select, delete on public.mail_message to authenticated;
grant update (application_id, match, category) on public.mail_message to authenticated;
grant select on public.mail_inbound to authenticated;
grant all on public.mail_message, public.mail_inbound to service_role;
```

## 086_copilot_autosend.sql

```sql
-- =============================================================================
-- 086 — Copilote : envoi auto (PROPOSÉE, jamais appliquée). Décision de Ben, 07/10/2026.
--
-- Deux modes d'envoi : « je clique » (défaut) et « envoi auto ». Le second est un RÉGLAGE
-- de la personne, éteint tant qu'elle ne l'a pas allumé après un avertissement. Même
-- allumé, le copilote ne clique sur le bouton final que si TOUTES les conditions sont
-- réunies ; sinon le remplissage retombe en « je clique », pour de bon.
--
--   copilot_autosend        le réglage : allumé ou non, version de l'avertissement
--                           acceptée, adaptateurs autorisés, entreprises, plafond du jour,
--                           durée du compte à rebours.
--   copilot_autosend_event  le journal : chaque décision (refus et sa raison, armement,
--                           annulation, clic). Aucune valeur saisie.
--   copilot_autosend_arm / _fire / _cancel
--                           la garde : l'extension ne clique qu'après un « oui » de la base.
--
-- Ce que la base garantit, quel que soit le client :
--   * le réglage ne s'écrit que sous le jeton de la personne (aucun worker ne l'allume) ;
--   * pas d'armement si le dossier en base porte un seul champ qui n'est pas « sûr », ou
--     une écriture non relue ; ni hors des adaptateurs et des entreprises autorisés ; ni
--     au-delà du plafond ; ni sur un formulaire en plusieurs étapes ;
--   * le compte à rebours est tenu PAR LA BASE : un clic demandé avant son terme est refusé ;
--   * une seule décision par remplissage : refusé ou annulé, il reste manuel ;
--   * couper le réglage pendant le compte à rebours annule l'envoi ;
--   * le journal ne s'écrit que par ces fonctions.
-- Ce que la base ne voit pas (captcha, page inattendue, onglet affiché, attestations,
-- adaptateur certifié, relecture) est ATTESTÉ par l'extension, clé par clé, et journalisé.
--
-- Suppose : 080. Additive (une colonne sur copilot_run, copilot_mark_submitted redéfinie).
-- Retour arrière : remettre copilot_mark_submitted de la 080 ; drop des 3 fonctions, des
--                  2 tables, de la colonne sent_by.
-- =============================================================================
create table if not exists public.copilot_autosend (
  user_id         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled         boolean not null default false,
  -- Version du texte d'avertissement acceptée à l'activation : s'il change, l'app redemande.
  warning_version int,
  enabled_at      timestamptz,
  -- Adaptateurs où l'envoi auto est permis. « generic » n'y entre jamais.
  adapters        text[] not null default '{}'
                  check (adapters <@ array['greenhouse','lever','ashby','workday','smartrecruiters']::text[]),
  -- all : toutes les entreprises · only : seulement celles de la liste · except : toutes sauf elles
  company_mode    text not null default 'all' check (company_mode in ('all','only','except')),
  companies       text[] not null default '{}' check (cardinality(companies) <= 200),  -- noms en minuscules
  daily_cap       int  not null default 5  check (daily_cap between 1 and 20),
  countdown_s     int  not null default 10 check (countdown_s between 5 and 60),
  updated_at      timestamptz not null default now(),
  check (not enabled or (warning_version is not null and enabled_at is not null
                         and cardinality(adapters) >= 1))
);

create table if not exists public.copilot_autosend_event (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  -- Le journal survit au remplissage : il compte dans le plafond du jour.
  run_id     uuid references public.copilot_run(id) on delete set null,
  provider   text,
  decision   text not null check (decision in ('declined','armed','cancelled','clicked')),
  reason     text,
  checks     jsonb check (checks is null or octet_length(checks::text) <= 2048),
  created_at timestamptz not null default now()
);
create index if not exists copilot_autosend_event_user_idx
  on public.copilot_autosend_event (user_id, created_at desc);
create unique index if not exists copilot_autosend_event_once
  on public.copilot_autosend_event (run_id, decision)
  where run_id is not null and decision in ('armed','cancelled','clicked');

alter table public.copilot_run
  add column if not exists sent_by text check (sent_by in ('person','auto'));

alter table public.copilot_autosend       enable row level security;
alter table public.copilot_autosend_event enable row level security;
drop policy if exists copilot_autosend_own               on public.copilot_autosend;
drop policy if exists copilot_autosend_event_self_select on public.copilot_autosend_event;
create policy copilot_autosend_own on public.copilot_autosend for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy copilot_autosend_event_self_select on public.copilot_autosend_event
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.copilot_autosend, public.copilot_autosend_event
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.copilot_autosend to authenticated;
grant select on public.copilot_autosend_event to authenticated;
-- Un worker lit le réglage et le journal ; il n'allume rien et n'écrit pas le journal.
grant select on public.copilot_autosend, public.copilot_autosend_event to service_role;

-- ---------------------------------------------------------------------------
-- Armer : « tout est-il réuni pour envoyer ce remplissage sans la personne ? »
-- Rend {ok, reason, countdown_s}. SECURITY DEFINER : seule voie d'écriture du journal.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_autosend_arm(p_run uuid, p_checks jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_run     public.copilot_run;
  v_set     public.copilot_autosend;
  v_company text;
  v_dossier jsonb;
  v_reason  text;
  v_key     text;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  select * into v_run from public.copilot_run where id = p_run and user_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 86));
  select * into v_set from public.copilot_autosend where user_id = v_uid;
  -- Réglage éteint, ou remplissage pas prêt : ce n'est pas une décision sur ce remplissage.
  if v_set.user_id is null or not v_set.enabled then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if v_run.state <> 'review' then
    return jsonb_build_object('ok', false, 'reason', 'not_ready');
  end if;
  select lower(btrim(o.company)), a.dossier into v_company, v_dossier
    from public.application a join public.opportunity o on o.id = a.opportunity_id
   where a.id = v_run.application_id and a.user_id = v_uid;
  -- Une seule décision par remplissage : refusé ou annulé, il reste manuel.
  if exists (select 1 from public.copilot_autosend_event e where e.run_id = p_run) then
    return jsonb_build_object('ok', false, 'reason', 'already_decided');
  end if;
  v_reason := case
    when v_run.provider is null or not (v_run.provider = any (v_set.adapters)) then 'adapter'
    when coalesce(v_run.step_count, 1) > 1 then 'multi_step'
    when v_set.company_mode = 'only'   and not (v_company = any (v_set.companies)) then 'company'
    when v_set.company_mode = 'except' and v_company = any (v_set.companies)       then 'company'
    when (select count(*) from public.copilot_autosend_event e
           where e.user_id = v_uid and e.decision = 'clicked'
             and e.created_at > now() - interval '24 hours') >= v_set.daily_cap then 'daily_cap'
    when v_dossier is null or jsonb_typeof(v_dossier -> 'fields') is distinct from 'array'
         or jsonb_array_length(v_dossier -> 'fields') = 0 then 'no_dossier'
    -- Un seul champ qui n'est pas « sûr » (à vérifier, à toi, état absent) : pas d'envoi auto.
    when exists (select 1 from jsonb_array_elements(v_dossier -> 'fields') f
                  where f ->> 'kind' is distinct from 'hidden'
                    and f ->> 'state' is distinct from 'sure') then 'not_all_sure'
    -- Chaque champ a été écrit ET relu dans la page (vide voulu compris).
    when exists (select 1 from jsonb_array_elements(v_dossier -> 'fields') f
                  where f ->> 'kind' is distinct from 'hidden'
                    and v_dossier -> 'runner' -> 'fields' -> (f ->> 'key') ->> 'write'
                        is distinct from 'ok') then 'write_not_verified'
    else null end;
  if v_reason is null then
    -- Ce que seule la page sait : attesté par l'extension, clé par clé.
    foreach v_key in array array['attestations','no_captcha','certified','reread_ok','expected_page','visible'] loop
      if p_checks -> v_key is distinct from 'true'::jsonb then
        v_reason := v_key;
        exit;
      end if;
    end loop;
  end if;
  insert into public.copilot_autosend_event (user_id, run_id, provider, decision, reason, checks)
  values (v_uid, p_run, v_run.provider,
          case when v_reason is null then 'armed' else 'declined' end, v_reason, p_checks);
  return jsonb_build_object('ok', v_reason is null, 'reason', v_reason,
                            'countdown_s', v_set.countdown_s);
end $$;

-- ---------------------------------------------------------------------------
-- Feu vert : le compte à rebours est écoulé, rien n'a changé. L'extension ne clique
-- QUE sur {ok: true}. Trop tôt : refus sans trace (elle redemandera). Réglage coupé,
-- plafond atteint, remplissage plus prêt, délai dépassé : annulé pour de bon.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_autosend_fire(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_set    public.copilot_autosend;
  v_arm    public.copilot_autosend_event;
  v_state  text;
  v_reason text;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  select state into v_state from public.copilot_run where id = p_run and user_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 86));
  select * into v_set from public.copilot_autosend where user_id = v_uid;
  select * into v_arm from public.copilot_autosend_event
   where run_id = p_run and user_id = v_uid and decision = 'armed';
  v_reason := case
    when v_arm.id is null then 'not_armed'
    when exists (select 1 from public.copilot_autosend_event e
                  where e.run_id = p_run and e.decision in ('cancelled','clicked')) then 'already_decided'
    when v_set.user_id is null or not v_set.enabled then 'off'
    when clock_timestamp() < v_arm.created_at + make_interval(secs => v_set.countdown_s) then 'too_early'
    when v_state <> 'review' then 'not_ready'
    when clock_timestamp() > v_arm.created_at + make_interval(secs => v_set.countdown_s)
                             + interval '2 minutes' then 'stale'
    when (select count(*) from public.copilot_autosend_event e
           where e.user_id = v_uid and e.decision = 'clicked'
             and e.created_at > now() - interval '24 hours') >= v_set.daily_cap then 'daily_cap'
    else null end;
  if v_reason is null then
    insert into public.copilot_autosend_event (user_id, run_id, provider, decision)
    values (v_uid, p_run, v_arm.provider, 'clicked');
  elsif v_reason in ('off','not_ready','stale','daily_cap') then
    insert into public.copilot_autosend_event (user_id, run_id, provider, decision, reason)
    values (v_uid, p_run, v_arm.provider, 'cancelled', v_reason);
  end if;
  return jsonb_build_object('ok', v_reason is null, 'reason', v_reason);
end $$;

-- Annuler pendant le compte à rebours (la personne, ou l'extension : captcha apparu,
-- onglet masqué, champ modifié…). Sans effet si rien n'est armé ou si c'est déjà joué.
create or replace function public.copilot_autosend_cancel(p_run uuid, p_reason text default 'person')
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_arm public.copilot_autosend_event;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 86));
  select * into v_arm from public.copilot_autosend_event
   where run_id = p_run and user_id = v_uid and decision = 'armed';
  if v_arm.id is null or exists (select 1 from public.copilot_autosend_event e
                                  where e.run_id = p_run and e.decision in ('cancelled','clicked')) then
    return false;
  end if;
  insert into public.copilot_autosend_event (user_id, run_id, provider, decision, reason)
  values (v_uid, p_run, v_arm.provider, 'cancelled', left(coalesce(p_reason, 'person'), 60));
  return true;
end $$;

revoke all on function public.copilot_autosend_arm(uuid, jsonb)   from public, anon;
revoke all on function public.copilot_autosend_fire(uuid)         from public, anon;
revoke all on function public.copilot_autosend_cancel(uuid, text) from public, anon;
grant execute on function public.copilot_autosend_arm(uuid, jsonb)   to authenticated;
grant execute on function public.copilot_autosend_fire(uuid)         to authenticated;
grant execute on function public.copilot_autosend_cancel(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- copilot_mark_submitted (080) redéfinie : note QUI a cliqué. La base le déduit du
-- journal (un feu vert a-t-il été donné à ce remplissage ?), jamais d'un dire du client.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_mark_submitted(p_run uuid, p_note text default null)
returns public.copilot_run
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_run  public.copilot_run;
  v_now  timestamptz := now();
  v_auto boolean;
begin
  select * into v_run from public.copilot_run where id = p_run for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  if v_run.state = 'submitted' then
    return v_run;
  end if;
  if v_run.state not in ('review','unconfirmed') then
    raise exception using errcode = 'P0001',
      message = 'Ce remplissage n''en est pas à l''envoi.';
  end if;
  v_auto := exists (select 1 from public.copilot_autosend_event e
                     where e.run_id = p_run and e.decision = 'clicked');
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run
     set state = 'submitted', submitted_at = v_now,
         submit_clicked_at = coalesce(submit_clicked_at, v_now),
         sent_by = case when v_auto then 'auto' else 'person' end
   where id = p_run
   returning * into v_run;
  perform set_config('kairo.copilot_submit', '', true);
  update public.application
     set status = 'applied', applied_at = (v_now at time zone 'UTC')::date,
         apply_status = 'submitted', submitted_at = v_now, apply_error = null,
         current_step = 'sent', next_action = 'Relancer dans 10 jours',
         next_due_at = v_now + interval '10 days', updated_at = v_now
   where id = v_run.application_id;
  insert into public.application_event (application_id, step, occurred_at, source, note)
  values (v_run.application_id, 'sent', v_now, 'copilot',
          left(coalesce(p_note, case when v_auto
                 then 'Envoyée par l''envoi auto du copilote, toutes conditions réunies'
                 else 'Envoyée par toi, formulaire rempli avec le copilote' end), 300));
  insert into public.activity (application_id, type, content)
  values (v_run.application_id, 'status_change',
          case when v_auto then 'Candidature envoyée (copilote, envoi auto)'
               else 'Candidature envoyée (copilote)' end);
  return v_run;
end $$;
revoke all on function public.copilot_mark_submitted(uuid, text) from public, anon;
grant execute on function public.copilot_mark_submitted(uuid, text) to authenticated, service_role;
```

## Script d'épreuve (à transformer en `scraper/tests/test_copilot_db.py`)

```sql
-- Épreuve des migrations proposées 080-086 sur Postgres local (jamais la prod).
-- Deux comptes : Ben (propriétaire) et Alice (second compte). Chaque bloc `do` lève une
-- exception si une garantie ne tient pas ; le script s'arrête alors (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set ben   '18142fb3-2c50-439b-b672-07f75ea2f332'
\set alice 'aaaaaaaa-0000-4000-8000-000000000001'

-- Base locale : inscriptions ouvertes pour créer le second compte (verrou de la 034).
update public.kairo_config set signup_open = true;
insert into auth.users (id, email) values (:'alice', 'alice@example.org') on conflict do nothing;

-- Données de départ (service) : une offre du catalogue, une candidature par compte.
insert into public.opportunity (id, space, kind, title, company, url, source, dedupe_hash)
values ('00000000-0000-4000-8000-0000000000a1', 'internship', 'internship', 'SWE Intern', 'Acme',
        'https://job-boards.greenhouse.io/acme/jobs/1', 'ats:greenhouse:acme', 'copilot-test-1')
on conflict do nothing;
insert into public.application (id, opportunity_id, user_id, status)
values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', :'ben', 'saved'),
       ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a1', :'alice', 'saved')
on conflict do nothing;

create or replace function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end $$;

-- ───────────────────────── 1. Remplissages : RLS, garde, unicité ─────────────────────────
begin;
select pg_temp.as_user(:'ben');
insert into public.copilot_batch (id, label) values ('00000000-0000-4000-8000-0000000000c1', 'lot test');
insert into public.copilot_run (id, batch_id, application_id, state, user_id)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1',
        '00000000-0000-4000-8000-0000000000b1', 'submitted', 'aaaaaaaa-0000-4000-8000-000000000001');
do $$
declare r public.copilot_run;
begin
  select * into r from public.copilot_run where id = '00000000-0000-4000-8000-0000000000d1';
  assert r.user_id = '18142fb3-2c50-439b-b672-07f75ea2f332', 'le compte est posé par la base';
  assert r.state = 'queued', 'un remplissage naît « queued », quoi que dise le client';
  assert pg_temp.refused($q$insert into public.copilot_run (application_id)
    values ('00000000-0000-4000-8000-0000000000b1')$q$), 'un seul remplissage vivant par candidature';
  assert pg_temp.refused($q$insert into public.copilot_run (application_id)
    values ('00000000-0000-4000-8000-0000000000b2')$q$), 'pas de remplissage sur la candidature d''un autre';
  assert pg_temp.refused($q$update public.copilot_run set state = 'submitted'
    where id = '00000000-0000-4000-8000-0000000000d1'$q$), '« submitted » ne s''écrit pas à la main';
  assert pg_temp.refused($q$update public.copilot_run set state = 'blocked'
    where id = '00000000-0000-4000-8000-0000000000d1'$q$), 'bloqué exige une raison';
  assert pg_temp.refused($q$select public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1')$q$),
    'pas d''envoi marqué avant la relecture';
end $$;
commit;

begin;
select pg_temp.as_user(:'alice');
do $$
begin
  assert (select count(*) from public.copilot_run) = 0, 'Alice ne voit aucun remplissage de Ben';
  assert (select count(*) from public.copilot_batch) = 0, 'Alice ne voit aucun lot de Ben';
  assert pg_temp.refused($q$select public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1')$q$),
    'Alice ne marque pas l''envoi de Ben';
  assert pg_temp.refused($q$select public.copilot_task_enqueue('00000000-0000-4000-8000-0000000000d1', 'resolve', '{}')$q$),
    'Alice ne dépose pas de tâche sur le remplissage de Ben';
end $$;
commit;

-- ───────────────────────── 2. File du cerveau : routage par la base ─────────────────────────
begin;
select pg_temp.as_user(:'ben');
select public.copilot_task_enqueue('00000000-0000-4000-8000-0000000000d1', 'resolve', '{"step":0}') as ben_task \gset
do $$
begin
  assert (select backend from public.copilot_task limit 1) = 'claude-cli', 'propriétaire → claude-cli';
  assert pg_temp.refused($q$select public.copilot_task_enqueue('00000000-0000-4000-8000-0000000000d1', 'resolve', '{"step":0}')$q$),
    'une seule résolution ouverte par remplissage';
  assert pg_temp.refused($q$insert into public.copilot_task (user_id, run_id, kind, backend, input)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', '00000000-0000-4000-8000-0000000000d1', 'draft', 'sdk', '{}')$q$),
    'aucune écriture directe dans la file';
  assert pg_temp.refused($q$select * from public.copilot_task_claim('claude-cli', 'x')$q$),
    'un compte ne prend pas de tâche';
end $$;
commit;

begin;
select pg_temp.as_user(:'alice');
insert into public.copilot_run (id, application_id) values
  ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000b2');
select public.copilot_task_enqueue('00000000-0000-4000-8000-0000000000d2', 'resolve', '{"step":0}') as alice_task \gset
do $$
begin
  assert (select count(*) from public.copilot_task) = 1, 'Alice ne voit que sa tâche';
  assert (select backend from public.copilot_task) = 'sdk', 'tout autre compte → sdk';
end $$;
commit;

-- Workers (service_role) : chacun son backend, jamais l'abonnement pour un tiers.
begin;
set local role service_role;
do $$
declare t public.copilot_task;
begin
  select * into t from public.copilot_task_claim('claude-cli', 'mac');
  assert t.user_id = '18142fb3-2c50-439b-b672-07f75ea2f332' and t.status = 'running', 'le Mac prend la tâche de Ben';
  assert (select count(*) from public.copilot_task_claim('claude-cli', 'mac')) = 0, 'et rien d''autre';
  select * into t from public.copilot_task_claim('sdk', 'cloud');
  assert t.user_id = 'aaaaaaaa-0000-4000-8000-000000000001', 'le cloud prend la tâche d''Alice';
  assert pg_temp.refused($q$update public.copilot_task set backend = 'claude-cli'
    where user_id = 'aaaaaaaa-0000-4000-8000-000000000001'$q$), 'claude-cli refusé pour un tiers, même en service';
  assert pg_temp.refused($q$update public.copilot_task set backend = 'sdk'
    where user_id = '18142fb3-2c50-439b-b672-07f75ea2f332'$q$), 'jamais de backend facturé pour le propriétaire';
  update public.copilot_task set status = 'done', finished_at = now();
end $$;
commit;

-- ───────────────────────── 3. Envoi constaté : tout change ensemble ─────────────────────────
begin;
select pg_temp.as_user(:'ben');
update public.copilot_run set state = 'review' where id = '00000000-0000-4000-8000-0000000000d1';
select state from public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1');
select state from public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1');  -- rejouable
do $$
declare a public.application;
begin
  select * into a from public.application where id = '00000000-0000-4000-8000-0000000000b1';
  assert a.status = 'applied' and a.apply_status = 'submitted' and a.current_step = 'sent', 'carte en « Candidaté »';
  assert a.applied_at is not null and a.next_due_at is not null, 'date et relance posées';
  assert (select count(*) from public.application_event
           where application_id = a.id and step = 'sent' and source = 'copilot') = 1, 'une seule étape « sent », source copilot';
  assert (select count(*) from public.activity where application_id = a.id) = 1, 'une seule ligne de journal';
  assert pg_temp.refused($q$update public.copilot_run set state = 'review'
    where id = '00000000-0000-4000-8000-0000000000d1'$q$), 'un remplissage terminé ne repart pas';
  -- Terminé : un nouveau remplissage redevient possible (ex. poste rouvert).
  insert into public.copilot_run (application_id) values ('00000000-0000-4000-8000-0000000000b1');
end $$;
rollback;

-- ───────────────────────── 4. Mémoire : versions, portées, sensibles ─────────────────────────
begin;
select pg_temp.as_user(:'ben');
insert into public.answer_memory (id, fingerprint, label, qtype, value, origin)
values ('00000000-0000-4000-8000-0000000000e1', 'aaaaaaaaaaaaaaaaaaaaaaaa', 'How did you hear about us?', 'choice', '"LinkedIn"', 'typed');
update public.answer_memory set value = '"University"', origin = 'corrected' where id = '00000000-0000-4000-8000-0000000000e1';
select public.answer_memory_touch(array['00000000-0000-4000-8000-0000000000e1'::uuid]);
do $$
declare m public.answer_memory;
begin
  select * into m from public.answer_memory where id = '00000000-0000-4000-8000-0000000000e1';
  assert m.version = 2 and m.uses = 1, 'la correction crée une version, l''usage non';
  assert (select value from public.answer_memory_version where memory_id = m.id and version = 1) = '"LinkedIn"',
    'la valeur d''avant est gardée';
  assert pg_temp.refused($q$insert into public.answer_memory_version (memory_id, user_id, version, origin)
    values ('00000000-0000-4000-8000-0000000000e1', '18142fb3-2c50-439b-b672-07f75ea2f332', 9, 'typed')$q$),
    'personne n''écrit l''historique à la main';
  assert pg_temp.refused($q$insert into public.answer_memory (fingerprint, label, qtype, class, value, origin)
    values ('bbbbbbbbbbbbbbbbbbbbbbbb', 'Authorized to work in the US?', 'choice', 'work_auth', '"No"', 'typed')$q$),
    'droit au travail : portée pays obligatoire';
  insert into public.answer_memory (fingerprint, scope, label, qtype, class, value, origin)
  values ('bbbbbbbbbbbbbbbbbbbbbbbb', 'country:US', 'Authorized to work in the US?', 'choice', 'work_auth', '"No"', 'typed'),
         ('bbbbbbbbbbbbbbbbbbbbbbbb', 'country:CH', 'Authorized to work in the country?', 'choice', 'work_auth', '"Yes"', 'typed');
  assert pg_temp.refused($q$insert into public.answer_memory (fingerprint, scope, label, qtype, class, sensitive_open, value, origin)
    values ('cccccccccccccccccccccccc', 'country:US', 'What support do you need?', 'textarea', 'work_auth', true, '"un texte"', 'typed')$q$),
    'sensible ouverte : jamais de valeur en base';
  insert into public.answer_memory (fingerprint, scope, label, qtype, class, sensitive_open, value, origin)
  values ('cccccccccccccccccccccccc', 'country:US', 'What support do you need?', 'textarea', 'work_auth', true, null, 'typed');
  insert into public.answer_alias (role, label_norm, label)
  values ('school', 'swiss federal institute of technology lausanne epfl', 'Swiss Federal Institute of Technology Lausanne (EPFL)');
  -- Le choix de Ben du 07/10 : « cocher » pour les dix types, écrits sous SON jeton.
  insert into public.attestation_choice (type, choice)
  select t, 'check' from unnest(array['truthfulness','privacy_notice','data_processing','data_retention','talent_pool',
                                      'marketing','background_check','criminal_record','sanctions','non_compete']) t;
  assert (select count(*) from public.attestation_choice) = 10, 'dix types, dix règles';
  assert pg_temp.refused($q$insert into public.attestation_choice (type, choice) values ('other', 'check')$q$),
    'pas de choix enregistré pour une case inclassable';
  insert into public.attestation_wording (fingerprint, label, type)
  values ('dddddddddddddddddddddddd', 'I have read the privacy policy', 'privacy_notice');
  assert (select checked_means from public.attestation_wording) = 'accept', 'une case cochée vaut accord, sauf mention contraire';
  insert into public.attestation_wording (fingerprint, label, type, checked_means)
  values ('eeeeeeeeeeeeeeeeeeeeeeee', 'Tick this box if you do NOT want to receive our news', 'marketing', 'refuse');
  assert pg_temp.refused($q$insert into public.attestation_wording (fingerprint, label, type, checked_means)
    values ('ffffffffffffffffffffffff', 'x', 'marketing', 'peut-être')$q$), 'le sens d''une case est accord ou refus';
  insert into public.answer_learning (field_type, mode) values ('alias', 'always'), ('free_text', 'never');
  assert pg_temp.refused($q$insert into public.answer_learning (field_type, mode) values ('choice', 'ask')$q$),
    '« demander » ne s''enregistre pas : c''est l''absence de ligne';
end $$;
commit;

begin;
select pg_temp.as_user(:'alice');
do $$
begin
  assert (select count(*) from public.answer_memory) = 0, 'Alice ne lit rien de la mémoire de Ben';
  assert (select count(*) from public.answer_memory_version) = 0, 'ni de son historique';
  assert (select count(*) from public.answer_alias) = 0, 'ni de ses alias';
  assert (select count(*) from public.attestation_choice) = 0, 'ni de ses choix d''attestation';
  assert (select count(*) from public.attestation_wording) = 0, 'ni de ses formulations';
  assert (select count(*) from public.answer_learning) = 0, 'ni de ses préférences d''apprentissage';
  update public.answer_memory set value = '"pirate"';
  assert not found, 'Alice ne modifie rien de la mémoire de Ben';
end $$;
commit;

begin;
set local role service_role;
do $$
begin
  assert (select count(*) from public.answer_memory) = 4, 'un worker LIT la mémoire';
  assert pg_temp.refused($q$update public.answer_memory set value = '"machine"'$q$), 'un worker n''écrit pas la mémoire';
  assert pg_temp.refused($q$insert into public.answer_alias (user_id, role, label_norm, label)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'major', 'x', 'x')$q$), 'ni les alias';
  assert pg_temp.refused($q$insert into public.attestation_choice (user_id, type, choice)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'truthfulness', 'check')$q$), 'ni un choix d''attestation';
  assert (select count(*) from public.answer_learning) = 2, 'un worker LIT les préférences d''apprentissage';
  assert pg_temp.refused($q$update public.answer_learning set mode = 'always'$q$), 'il ne les écrit pas';
end $$;
commit;

-- ───────────────────────── 5. Mesure et e-mails ─────────────────────────
begin;
select pg_temp.as_user(:'ben');
insert into public.copilot_field_outcome (run_id, field_key, provider, widget, source, confidence, required, written, verified, final_same, final_empty)
values ('00000000-0000-4000-8000-0000000000d1', 'first_name', 'greenhouse', 'text', 'profile', 'high', true, true, true, true, false),
       ('00000000-0000-4000-8000-0000000000d1', 'question_1', 'greenhouse', 'react_select', 'llm', 'low', true, true, true, false, false);
do $$
begin
  assert pg_temp.refused($q$update public.copilot_field_outcome set final_same = true$q$), 'la mesure ne se réécrit pas';
  assert pg_temp.refused($q$insert into public.mail_message (user_id, channel, external_id, received_at, sender_domain, category)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'gmail', 'm1', now(), 'greenhouse-mail.io', 'ack')$q$),
    'un compte n''insère pas d''e-mail de suivi';
end $$;
commit;

begin;
set local role service_role;
insert into public.mail_message (id, user_id, channel, external_id, received_at, sender_domain, subject, category, application_id, match)
values ('00000000-0000-4000-8000-0000000000f1', :'ben', 'gmail', 'm1', now(), 'us.greenhouse-mail.io',
        'Thank you for applying to Acme', 'ack', '00000000-0000-4000-8000-0000000000b1', 'auto');
do $$
begin
  assert pg_temp.refused($q$insert into public.mail_message (user_id, channel, external_id, received_at, sender_domain, category)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'gmail', 'm2', now(), 'acme.com', 'rejection')$q$),
    'un refus sans citation est refusé';
  assert pg_temp.refused($q$insert into public.mail_message (user_id, channel, external_id, received_at, sender_domain, category)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'gmail', 'm1', now(), 'acme.com', 'ack')$q$),
    'le même message n''entre pas deux fois';
end $$;
commit;

begin;
select pg_temp.as_user(:'alice');
do $$
begin
  assert (select count(*) from public.mail_message) = 0, 'Alice ne lit aucun e-mail de Ben';
  assert (select count(*) from public.copilot_field_outcome) = 0, 'ni sa mesure';
  assert (select count(*) from public.copilot_first_try) = 0, 'ni la vue de mesure';
end $$;
commit;

begin;
select pg_temp.as_user(:'ben');
update public.mail_message set match = 'manual' where id = '00000000-0000-4000-8000-0000000000f1';
do $$
begin
  assert pg_temp.refused($q$update public.mail_message set quote = 'inventée' where id = '00000000-0000-4000-8000-0000000000f1'$q$),
    'la personne rattache, elle ne réécrit pas la preuve';
end $$;
commit;

-- Mesure du garde-fou (choix 3A) : ce qui part « à vérifier » sans avoir été relu.
begin;
select pg_temp.as_user(:'ben');
update public.copilot_run set state = 'review' where id = '00000000-0000-4000-8000-0000000000d1';
select state from public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1');
insert into public.copilot_field_outcome (run_id, field_key, provider, widget, source, confidence, required, written, verified, final_same, final_empty, reviewed)
values ('00000000-0000-4000-8000-0000000000d1', 'school', 'greenhouse', 'react_select', 'alias', 'medium', true, true, true, true, false, true),
       ('00000000-0000-4000-8000-0000000000d1', 'why_us', 'greenhouse', 'react_select', 'llm', 'medium', false, true, true, true, false, false),
       ('00000000-0000-4000-8000-0000000000d1', 'hear_about', 'greenhouse', 'react_select', 'llm', 'low', false, true, true, true, false, null);
do $$
begin
  assert (select sum(sent_unreviewed) from public.copilot_first_try) = 3,
    'non relus : why_us, hear_about, et question_1 (incertain, relecture inconnue) — pas school (relu)';
  assert (select sum(sent_fields) from public.copilot_first_try) = 5, 'cinq champs partis non vides';
end $$;
rollback;

-- ───────────────────────── 6. Envoi auto : réglage, garde, journal ─────────────────────────
-- Six candidatures de Ben, six remplissages : chaque refus consomme le sien (une seule décision).
insert into public.opportunity (id, space, kind, title, company, url, source, dedupe_hash)
select ('00000000-0000-4000-8000-0000000000a' || n)::uuid, 'internship', 'internship', 'SWE Intern ' || n,
       case n when 7 then 'Initech' else 'Acme' end,
       'https://job-boards.greenhouse.io/acme/jobs/' || n, 'ats:greenhouse:acme', 'copilot-test-' || n
  from generate_series(3, 8) n
on conflict do nothing;
insert into public.application (id, opportunity_id, user_id, status, dossier)
select ('00000000-0000-4000-8000-0000000000b' || n)::uuid, ('00000000-0000-4000-8000-0000000000a' || n)::uuid,
       '18142fb3-2c50-439b-b672-07f75ea2f332', 'saved',
       case n when 3 then  -- un champ « à vérifier » : jamais d'envoi auto
         '{"fields":[{"key":"first_name","kind":"known","state":"sure"},{"key":"why","kind":"free_text","state":"check"}],
           "runner":{"fields":{"first_name":{"write":"ok"},"why":{"write":"ok"}}}}'::jsonb
       else
         '{"fields":[{"key":"first_name","kind":"known","state":"sure"},{"key":"gh_src","kind":"hidden"}],
           "runner":{"fields":{"first_name":{"write":"ok"}}}}'::jsonb end
  from generate_series(3, 8) n
on conflict do nothing;
update public.application set dossier =
  '{"fields":[{"key":"first_name","kind":"known","state":"sure"}],"runner":{"fields":{"first_name":{"write":"ok"}}}}'
 where id = '00000000-0000-4000-8000-0000000000b1';
\set ok '{"attestations":true,"no_captcha":true,"certified":true,"reread_ok":true,"expected_page":true,"visible":true}'

begin;
select pg_temp.as_user(:'ben');
insert into public.copilot_run (id, application_id)
select ('00000000-0000-4000-8000-0000000000d' || n)::uuid, ('00000000-0000-4000-8000-0000000000b' || n)::uuid
  from generate_series(3, 8) n;
update public.copilot_run set state = 'review', provider = 'greenhouse'
 where application_id::text like '00000000-0000-4000-8000-0000000000b%';
select set_config('test.ok', :'ok', true);
do $$
declare ok jsonb := current_setting('test.ok')::jsonb; r jsonb;
begin
  -- Éteint par défaut : aucune ligne = pas d'envoi auto, et rien au journal.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d1', ok);
  assert r ->> 'reason' = 'off' and (select count(*) from public.copilot_autosend_event) = 0, 'éteint par défaut';
  assert pg_temp.refused($q$insert into public.copilot_autosend (enabled) values (true)$q$),
    'pas d''activation sans avertissement accepté ni adaptateur choisi';
  assert pg_temp.refused($q$insert into public.copilot_autosend (enabled, warning_version, enabled_at, adapters)
    values (true, 1, now(), array['generic'])$q$), 'jamais d''envoi auto sur l''adaptateur générique';
  insert into public.copilot_autosend (enabled, warning_version, enabled_at, adapters, company_mode, companies, daily_cap)
  values (true, 1, now(), array['greenhouse'], 'except', array['initech'], 1);

  -- Un champ « à vérifier » dans le dossier : refus, journalisé, et le remplissage reste manuel.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d3', ok);
  assert r ->> 'ok' = 'false' and r ->> 'reason' = 'not_all_sure', 'un champ à vérifier = pas de clic';
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d3', ok);
  assert r ->> 'reason' = 'already_decided', 'refusé une fois, manuel pour de bon';
  -- Captcha visible (attesté par l'extension) : refus.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d4', ok || '{"no_captcha":false}');
  assert r ->> 'reason' = 'no_captcha', 'captcha = pas de clic';
  -- Une attestation sans règle, une clé manquante : refus.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d6', ok - 'attestations');
  assert r ->> 'reason' = 'attestations', 'attestation non résolue = pas de clic';
  -- Entreprise exclue par la personne.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d7', ok);
  assert r ->> 'reason' = 'company', 'entreprise exclue = pas de clic';
  -- Tout est réuni : armé. Le clic demandé avant la fin du compte à rebours est refusé.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d1', ok);
  assert r ->> 'ok' = 'true' and (r ->> 'countdown_s')::int = 10, 'armé, compte à rebours de 10 s';
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d1');
  assert r ->> 'reason' = 'too_early', 'le compte à rebours est tenu par la base';
  -- Annulation par la personne : plus jamais de clic sur ce remplissage.
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d5', ok);
  assert r ->> 'ok' = 'true', 'armé (à annuler)';
  assert public.copilot_autosend_cancel('00000000-0000-4000-8000-0000000000d5'), 'annulé';
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d5');
  assert r ->> 'reason' = 'already_decided', 'annulé = pas de clic';
  -- Un troisième, armé, pour l'épreuve « réglage coupé pendant le compte à rebours ».
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d8', ok);
  assert r ->> 'ok' = 'true', 'armé (réglage à couper)';
  assert pg_temp.refused($q$insert into public.copilot_autosend_event (user_id, run_id, decision)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', '00000000-0000-4000-8000-0000000000d1', 'clicked')$q$),
    'le journal ne s''écrit pas à la main (pas de faux feu vert)';
  assert pg_temp.refused($q$update public.copilot_autosend_event set created_at = now() - interval '1 hour'$q$),
    'ni ne se réécrit (pas de compte à rebours raccourci)';
end $$;
commit;

-- Le temps passe (ici : on vieillit les armements, ce qu'aucun compte ne peut faire).
update public.copilot_autosend_event set created_at = created_at - interval '11 seconds' where decision = 'armed';

begin;
select pg_temp.as_user(:'ben');
do $$
declare r jsonb; v public.copilot_run;
begin
  -- Réglage coupé pendant le compte à rebours : l'envoi est annulé.
  update public.copilot_autosend set enabled = false;
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d8');
  assert r ->> 'reason' = 'off', 'couper le réglage arrête l''envoi';
  update public.copilot_autosend set enabled = true;
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d8');
  assert r ->> 'reason' = 'already_decided', 'et il ne repart pas quand on le rallume';
  -- Compte à rebours écoulé, rien n'a changé : feu vert, une seule fois.
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d1');
  assert r ->> 'ok' = 'true', 'feu vert après le compte à rebours';
  r := public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d1');
  assert r ->> 'reason' = 'already_decided', 'un seul clic par remplissage';
  v := public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d1');
  assert v.sent_by = 'auto', 'la base note que c''est l''envoi auto qui a cliqué';
  assert (select note from public.application_event where application_id = v.application_id and step = 'sent')
         like 'Envoyée par l''envoi auto%', 'et le parcours le dit';
  -- Plafond du jour (1 ici) atteint : le suivant retombe en « je clique ».
  insert into public.copilot_run (id, application_id) values
    ('00000000-0000-4000-8000-0000000000d9', '00000000-0000-4000-8000-0000000000b1');
  update public.copilot_run set state = 'review', provider = 'greenhouse' where id = '00000000-0000-4000-8000-0000000000d9';
  r := public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d9',
       '{"attestations":true,"no_captcha":true,"certified":true,"reread_ok":true,"expected_page":true,"visible":true}');
  assert r ->> 'reason' = 'daily_cap', 'plafond du jour = pas de clic';
  -- Un envoi par la personne reste noté « person ».
  update public.copilot_run set state = 'review' where id = '00000000-0000-4000-8000-0000000000d4';
  v := public.copilot_mark_submitted('00000000-0000-4000-8000-0000000000d4');
  assert v.sent_by = 'person', 'clic de la personne : noté comme tel';
  assert (select count(*) from public.copilot_autosend_event where decision = 'clicked') = 1, 'un seul clic au journal';
end $$;
commit;

begin;
select pg_temp.as_user(:'alice');
do $$
begin
  assert (select count(*) from public.copilot_autosend) = 0, 'Alice ne voit pas le réglage de Ben';
  assert (select count(*) from public.copilot_autosend_event) = 0, 'ni son journal';
  assert pg_temp.refused($q$select public.copilot_autosend_arm('00000000-0000-4000-8000-0000000000d6', '{}')$q$),
    'Alice n''arme pas un remplissage de Ben';
  assert pg_temp.refused($q$select public.copilot_autosend_fire('00000000-0000-4000-8000-0000000000d6')$q$),
    'ni ne donne de feu vert';
  update public.copilot_autosend set enabled = true;
  assert not found, 'ni ne touche à son réglage';
end $$;
commit;

begin;
set local role service_role;
do $$
begin
  assert (select count(*) from public.copilot_autosend) = 1, 'un worker LIT le réglage';
  assert pg_temp.refused($q$update public.copilot_autosend set enabled = true, daily_cap = 20$q$),
    'aucun worker n''allume ni n''élargit l''envoi auto';
  assert pg_temp.refused($q$insert into public.copilot_autosend_event (user_id, decision)
    values ('18142fb3-2c50-439b-b672-07f75ea2f332', 'clicked')$q$), 'ni n''écrit le journal';
end $$;
commit;

-- anon : rien, nulle part.
begin;
set local role anon;
do $$
declare t text;
begin
  foreach t in array array['copilot_batch','copilot_run','copilot_task','answer_memory','answer_memory_version',
                           'answer_alias','answer_learning','attestation_choice','attestation_wording','copilot_field_outcome',
                           'mail_message','mail_inbound','copilot_first_try',
                           'copilot_autosend','copilot_autosend_event'] loop
    assert pg_temp.refused(format('select 1 from public.%I limit 1', t)), 'anon lit ' || t;
  end loop;
  assert pg_temp.refused($q$select public.copilot_task_enqueue(gen_random_uuid(), 'resolve', '{}')$q$), 'anon enfile';
  assert pg_temp.refused($q$select public.copilot_mark_submitted(gen_random_uuid())$q$), 'anon marque un envoi';
  assert pg_temp.refused($q$select public.copilot_autosend_arm(gen_random_uuid(), '{}')$q$), 'anon arme un envoi auto';
  assert pg_temp.refused($q$select public.copilot_autosend_fire(gen_random_uuid())$q$), 'anon donne un feu vert';
  assert pg_temp.refused($q$select public.copilot_autosend_cancel(gen_random_uuid())$q$), 'anon annule';
end $$;
commit;

-- Effacement d'un compte : tout part en cascade (RGPD).
begin;
delete from auth.users where id = :'alice';
do $$
begin
  assert (select count(*) from public.copilot_run  where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 0, 'remplissages effacés';
  assert (select count(*) from public.copilot_task where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 0, 'tâches effacées';
end $$;
rollback;

\echo 'OK — 080-086 : toutes les garanties tiennent.'
```
