-- =============================================================================
-- 113 — Le relevé de notes, troisième document d'un compte (13/10/2026).
--
-- La 050 n'admet à l'écriture, dans `apply-documents/<compte>/`, que `cv.pdf` et
-- `cover-letter.pdf`. Le copilote joint aussi le relevé de notes que la personne dépose
-- une fois (Réglages › Copilote › Documents) : `transcript.pdf` s'y ajoute. Trois
-- documents à leur nom fixe — toujours pas un espace de stockage libre ; la lecture et
-- l'effacement restent ceux de la 050 (chacun son dossier).
--
-- Sans cette migration, le dépôt du relevé est refusé par le stockage (le CV passe) :
-- Réglages le dit, rien d'autre ne casse.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/113_transcript_document_down.sql.
-- =============================================================================

drop policy if exists apply_documents_self_insert on storage.objects;
drop policy if exists apply_documents_self_update on storage.objects;

create policy apply_documents_self_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'apply-documents'
              and name in ((select auth.uid())::text || '/cv.pdf',
                           (select auth.uid())::text || '/cover-letter.pdf',
                           (select auth.uid())::text || '/transcript.pdf'));
create policy apply_documents_self_update on storage.objects for update to authenticated
  using (bucket_id = 'apply-documents'
         and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'apply-documents'
              and name in ((select auth.uid())::text || '/cv.pdf',
                           (select auth.uid())::text || '/cover-letter.pdf',
                           (select auth.uid())::text || '/transcript.pdf'));
