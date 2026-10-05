-- RETOUR ARRIÈRE de la migration 050 : retire le profil candidat en base.
-- ⚠ Détruit les profils saisis et leurs réponses sensibles chiffrées. Les fichiers des
--   compartiments (CV, captures) ne s'effacent PAS en SQL : les vider depuis le tableau de
--   bord Supabase (Storage) avant de supprimer les compartiments.
--   psql "$DB_URL" -f 050_apply_profile_down.sql
\set ON_ERROR_STOP on
drop policy if exists apply_documents_self_select on storage.objects;
drop policy if exists apply_documents_self_insert on storage.objects;
drop policy if exists apply_documents_self_update on storage.objects;
drop policy if exists apply_documents_self_delete on storage.objects;
drop policy if exists apply_captures_self_select  on storage.objects;
drop table if exists public.apply_profile_secret;
drop table if exists public.apply_profile;
