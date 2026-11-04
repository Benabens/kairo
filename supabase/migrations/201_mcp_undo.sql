-- 201 — Annuler une écriture du serveur MCP (`mcp_undo`) : décision de Ben du 04/11
-- (mcp/docs/confirmation.md § 3).
--
-- Chaque outil d'écriture du MCP (changer_etape, ajouter_wishlist, retirer_du_pipeline, ajouter_offre…)
-- note l'INVERSE de ce qu'il vient d'écrire et rend un jeton (= l'id de la ligne). L'outil
-- `annuler(jeton)` relit cette ligne et rejoue les inverses, sous la RLS du compte, en refusant toute
-- ligne qui a bougé depuis (garde `updated_at` ou empreinte des colonnes écrites).
--
-- Contenu (`units`) : par objet touché, son libellé lisible (« Acme — Intern »), l'étape posée et
-- celle à remettre, et des opérations { table, id, valeurs d'avant à remettre, garde }. Jamais un
-- document, jamais une réponse sensible ; une note ajoutée n'y figure que par son id et une empreinte.
-- Un retrait (retirer_du_pipeline) garde la ligne retirée pour la remettre à l'identique : ce sont
-- les données du compte, lisibles par lui seul, effacées à l'échéance.
--
-- Valable 7 jours (borné par la base). Aucun code en prod ne DÉPEND de cette table : sans elle,
-- les écritures se font et rendent `annulation: null`, `annuler` répond qu'il n'y a rien à annuler.
--
-- Écrite et testée sur la base de répétition (mcp/sql/201_mcp_undo.test.sql) ; à appliquer par
-- Cowork seulement. Additive.
-- Retour arrière : supabase/rollback/201_mcp_undo_down.sql

create table if not exists public.mcp_undo (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tool        text not null check (tool ~ '^[a-z][a-z0-9_]{0,63}$'),
  units       jsonb not null
              check (jsonb_typeof(units) = 'array' and jsonb_array_length(units) between 1 and 25
                     and octet_length(units::text) <= 262144),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  undone_at   timestamptz,
  outcome     jsonb check (outcome is null or octet_length(outcome::text) <= 16384)
);

create index if not exists mcp_undo_user_idx on public.mcp_undo (user_id, created_at desc);

comment on table public.mcp_undo is
  'Annulations des écritures du serveur MCP (migration 201) : inverses d''une écriture, rejoués par l''outil annuler sous la RLS du compte. Valables 7 jours.';

-- ---------------------------------------------------------------------------
-- Garde (SECURITY INVOKER). Insertion : la base pose le compte et les dates (échéance bornée à
-- 7 jours). Mise à jour : seule la clôture passe (`undone_at` + `outcome`, une fois) ; le contenu
-- d'une annulation ne se réécrit jamais.
-- ---------------------------------------------------------------------------
create or replace function public.mcp_undo_guard() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.user_id := v_uid;
    end if;
    new.created_at := now();
    new.undone_at  := null;
    new.outcome    := null;
    if new.expires_at is null or new.expires_at > now() + interval '7 days' then
      new.expires_at := now() + interval '7 days';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.user_id is distinct from old.user_id
     or new.tool is distinct from old.tool or new.units is distinct from old.units
     or new.created_at is distinct from old.created_at or new.expires_at is distinct from old.expires_at then
    raise exception using errcode = 'P0001', message = 'mcp_undo : seule la clôture d''une annulation peut changer.';
  end if;
  if old.undone_at is not null then
    raise exception using errcode = 'P0001', message = 'mcp_undo : annulation déjà faite.';
  end if;
  if new.undone_at is null then
    raise exception using errcode = 'P0001', message = 'mcp_undo : la clôture pose undone_at.';
  end if;
  new.undone_at := now();
  return new;
end;
$$;

drop trigger if exists mcp_undo_guard on public.mcp_undo;
create trigger mcp_undo_guard before insert or update on public.mcp_undo
  for each row execute function public.mcp_undo_guard();

-- ---------------------------------------------------------------------------
-- Accès : chaque compte ses lignes ; paywall comme toute table d'un compte (140, 170).
-- ---------------------------------------------------------------------------
alter table public.mcp_undo enable row level security;

drop policy if exists mcp_undo_own on public.mcp_undo;
create policy mcp_undo_own on public.mcp_undo for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.mcp_undo;
create policy paywall on public.mcp_undo as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.mcp_undo from public, anon, authenticated;
grant select, insert, update, delete on public.mcp_undo to authenticated;
grant all on public.mcp_undo to service_role;
