-- Retour arrière de la 113 : l'écriture dans `apply-documents` revient aux deux noms de la
-- 050 (`cv.pdf`, `cover-letter.pdf`). Les relevés déjà déposés restent lisibles et
-- effaçables par leur compte ; ils ne peuvent plus être remplacés.
drop policy if exists apply_documents_self_insert on storage.objects;
drop policy if exists apply_documents_self_update on storage.objects;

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
