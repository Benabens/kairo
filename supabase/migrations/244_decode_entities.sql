-- 244 — Titres, entreprises et lieux sans entités HTML (« R&amp;D » → « R&D »).
--
-- LinkedIn (par JobSpy) rend certains titres encodés ; le scan les décode désormais à l'entrée
-- (`scraper/sources/base.py`, `decode_entities`). Mesure prod du 11/12/2026 : 15 titres, tous
-- LinkedIn, aucune entreprise ni aucun lieu. Ce rattrapage décode les lignes déjà en base, avec
-- les mêmes règles : entité numérique (point-virgule facultatif), entité nommée courante avec son
-- point-virgule, double encodage défait (3 passes au plus), espace insécable → espace.
--
-- Additive et idempotente : une ligne propre n'est pas touchée, relancer ne change rien. Pas de
-- retour arrière : l'ancien texte de chaque champ réécrit reste dans
-- `kairo_private.entity_backfill_log` (sans clé étrangère vers `opportunity`, comme 242 : elle
-- ferait entrer le catalogue dans la sauvegarde légère).
--
-- Délai : réécrire un titre relit ses compétences (déclencheur `opportunity_skill_upd`, 242,
-- ~10 ms par offre). Le rattrapage avance par lots de 300 (comme #244) ; à 15 lignes, un lot.
-- L'empreinte (`dedupe_hash`) n'est pas recalculée ici : le scan suivant retrouve l'offre par son
-- adresse et la réécrit avec l'empreinte du texte décodé.

create schema if not exists kairo_private;

create table if not exists kairo_private.entity_backfill_log (
  id              bigint generated always as identity primary key,
  opportunity_id  uuid not null,
  field           text not null check (field in ('title', 'company', 'location')),
  before          text not null,
  after           text not null,
  at              timestamptz not null default now()
);
alter table kairo_private.entity_backfill_log enable row level security;
revoke all on kairo_private.entity_backfill_log from public, anon, authenticated;

create or replace function kairo_private.decode_entities(p_text text) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := p_text;
  v_out  text;
  v_rest text;
  v_m    text[];
  v_code bigint;
  v_rep  text;
begin
  if v_text is null or position('&' in v_text) = 0 then
    return v_text;
  end if;
  for pass in 1..3 loop
    v_out := '';
    v_rest := v_text;
    loop
      v_m := regexp_match(v_rest, '^(.*?)&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[A-Za-z][A-Za-z0-9]*;)(.*)$', 's');
      exit when v_m is null;
      v_rep := '&' || v_m[2];
      if left(v_m[2], 1) = '#' then
        begin
          v_code := case when lower(substr(v_m[2], 2, 1)) = 'x'
                         then ('x' || lpad(rtrim(substr(v_m[2], 3), ';'), 16, '0'))::bit(64)::bigint
                         else rtrim(substr(v_m[2], 2), ';')::bigint end;
          if v_code between 1 and 1114111 and v_code not between 55296 and 57343 then
            v_rep := chr(v_code::int);
          end if;
        exception when others then
          null;  -- nombre hors bornes : l'entité reste telle quelle
        end;
      else
        v_rep := case v_m[2]
          when 'amp;' then '&' when 'lt;' then '<' when 'gt;' then '>' when 'quot;' then '"'
          when 'apos;' then '''' when 'nbsp;' then ' ' when 'ndash;' then '–' when 'mdash;' then '—'
          when 'rsquo;' then '’' when 'lsquo;' then '‘' when 'hellip;' then '…'
          else v_rep end;
      end if;
      v_out := v_out || v_m[1] || v_rep;
      v_rest := v_m[3];
    end loop;
    v_out := v_out || v_rest;
    exit when v_out = v_text;
    v_text := v_out;
  end loop;
  return replace(v_text, chr(160), ' ');
end
$$;
revoke all on function kairo_private.decode_entities(text) from public, anon, authenticated;

-- Un lot : au plus `p_limit` offres décodées, l'ancien texte journalisé. Rend le nombre d'offres.
create or replace function kairo_private.decode_entities_batch(p_limit int default 300) returns int
language plpgsql
set search_path = ''
as $$
declare
  v_n int;
begin
  with todo as (
    select o.id, o.title, o.company, o.location,
           kairo_private.decode_entities(o.title) as t,
           kairo_private.decode_entities(o.company) as c,
           kairo_private.decode_entities(o.location) as l
    from public.opportunity o
    where o.title ~ '&' or o.company ~ '&' or o.location ~ '&'
  ),
  changed as (
    select * from todo
    where t is distinct from title or c is distinct from company or l is distinct from location
    order by id
    limit p_limit
  ),
  logged as (
    insert into kairo_private.entity_backfill_log (opportunity_id, field, before, after)
    select id, f.field, f.before, f.after
    from changed,
    lateral (values ('title', title, t), ('company', company, c), ('location', location, l)) as f(field, before, after)
    where f.before is distinct from f.after
  )
  update public.opportunity o
     set title = ch.t, company = ch.c, location = ch.l
    from changed ch
   where o.id = ch.id;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke all on function kairo_private.decode_entities_batch(int) from public, anon, authenticated;

do $$
declare
  v_n int;
  v_total int := 0;
begin
  loop
    v_n := kairo_private.decode_entities_batch(300);
    v_total := v_total + v_n;
    exit when v_n = 0;
  end loop;
  raise notice 'entités HTML décodées : % offre(s)', v_total;
end
$$;
