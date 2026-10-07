-- =============================================================================
-- 050 — Profil candidat en base, par utilisateur (lancement public, chantier 3).
--
-- Aujourd'hui le profil candidat est un fichier local (apply/profile.yaml) : seul
-- Ben peut préparer un dossier. Un autre compte saisit le sien dans Réglages ;
-- l'exécuteur du cloud (Railway, service_role) le relit pour remplir le formulaire.
-- Ben garde son fichier local en mode propriétaire : ces tables ne le concernent
-- que s'il les remplit.
--
--   apply_profile        : identité, liens, études, emploi, langues, disponibilités,
--                          banque de réponses libres. Lisible et modifiable par son
--                          seul propriétaire.
--   apply_profile_secret : réponses SENSIBLES (droit au travail par pays, visa,
--                          EEO, texte libre de sponsoring) — un seul champ `sealed`,
--                          chiffré AES-256-GCM hors de la base (clé
--                          KAIRO_APPLY_PROFILE_KEY, serveur de l'app + exécuteur ;
--                          jamais en base, jamais dans le navigateur). Dans CETTE
--                          table, une sauvegarde ne contient que du chiffré ; la
--                          réponse à une question fermée, une fois le dossier
--                          préparé, vit en clair dans application.dossier (RLS). Format : v1.<nonce b64url>.<chiffré+tag b64url>,
--                          donnée associée = user_id (un chiffré copié sur une autre
--                          ligne ne se déchiffre pas).
--   Stockage             : deux compartiments PRIVÉS, un dossier par utilisateur
--                          (<user_id>/…) : `apply-documents` (CV, lettre : PDF,
--                          déposés par l'utilisateur) et `apply-captures` (captures
--                          des essais, écrites par l'exécuteur, lues par
--                          l'utilisateur seulement).
--
-- Additif : aucune table, colonne ni donnée existante touchée. Contrat de tenancy
-- du lancement : user_id → auth.users on delete cascade, RLS
-- `user_id = (select auth.uid())`.
-- Retour arrière : supabase/rollback/050_apply_profile_down.sql.
-- =============================================================================

create table if not exists public.apply_profile (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb
             check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 32768),
  answers    jsonb not null default '[]'::jsonb
             check (jsonb_typeof(answers) = 'array' and octet_length(answers::text) <= 65536),
  updated_at timestamptz not null default now()
);

create table if not exists public.apply_profile_secret (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  sealed     text not null check (sealed ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
                                  and octet_length(sealed) <= 16384),
  updated_at timestamptz not null default now()
);

comment on table public.apply_profile is
  'Profil candidat par utilisateur (Candidater dans le cloud). Aucune réponse sensible ici.';
comment on table public.apply_profile_secret is
  'Réponses sensibles du profil candidat, chiffrées hors base (AES-256-GCM, KAIRO_APPLY_PROFILE_KEY). Jamais journalisé.';

alter table public.apply_profile        enable row level security;
alter table public.apply_profile_secret enable row level security;

drop policy if exists apply_profile_self        on public.apply_profile;
drop policy if exists apply_profile_secret_self on public.apply_profile_secret;
create policy apply_profile_self on public.apply_profile for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy apply_profile_secret_self on public.apply_profile_secret for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- `anon` reçoit tout par les privilèges par défaut de Supabase : le retirer nommément.
revoke all on public.apply_profile, public.apply_profile_secret from public, anon;
grant select, insert, update, delete on public.apply_profile, public.apply_profile_secret
  to authenticated;
grant all on public.apply_profile, public.apply_profile_secret to service_role;

-- ---------------------------------------------------------------------------
-- Stockage : compartiments privés, un dossier par utilisateur.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('apply-documents', 'apply-documents', false, 5242880, array['application/pdf']),
  ('apply-captures',  'apply-captures',  false, 8388608, array['image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists apply_documents_self_select on storage.objects;
drop policy if exists apply_documents_self_insert on storage.objects;
drop policy if exists apply_documents_self_update on storage.objects;
drop policy if exists apply_documents_self_delete on storage.objects;
drop policy if exists apply_captures_self_select  on storage.objects;

create policy apply_documents_self_select on storage.objects for select to authenticated
  using (bucket_id = 'apply-documents'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Écriture : deux documents par compte, à leur nom fixe — pas un espace de stockage libre.
create policy apply_documents_self_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'apply-documents'
              and name in ((select auth.uid())::text || '/cv.pdf',
                           (select auth.uid())::text || '/cover-letter.pdf'));
create policy apply_documents_self_update on storage.objects for update to authenticated
  using (bucket_id = 'apply-documents'
         and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'apply-documents'
              and name in ((select auth.uid())::text || '/cv.pdf',
                           (select auth.uid())::text || '/cover-letter.pdf'));
create policy apply_documents_self_delete on storage.objects for delete to authenticated
  using (bucket_id = 'apply-documents'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Captures : écrites par l'exécuteur (service_role), LUES par leur utilisateur — jamais
-- écrites ni effacées par lui (une capture est la preuve de ce qui a été saisi).
create policy apply_captures_self_select on storage.objects for select to authenticated
  using (bucket_id = 'apply-captures'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
