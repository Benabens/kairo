-- Retour arrière de la 142 (Entretiens). Les entretiens, exercices, réponses, ressources et
-- essais saisis sont PERDUS, et les captures avec leurs lignes. Les fichiers du bucket
-- `interview-files` restent dans le stockage : les retirer par l'API Storage (ou le tableau
-- de bord) AVANT ce script, puis supprimer le bucket — le SQL ne doit pas effacer
-- `storage.objects` lui-même. L'app tolère les tables absentes (« pas encore disponible »).
drop policy if exists interview_files_self_select on storage.objects;
drop policy if exists interview_files_self_insert on storage.objects;
drop policy if exists interview_files_self_delete on storage.objects;
-- Le bucket n'est retiré que vide ; si le stockage refuse la suppression en SQL, il reste
-- (à retirer depuis le tableau de bord) et le retour arrière continue.
do $$
begin
  delete from storage.buckets b
   where b.id = 'interview-files'
     and not exists (select 1 from storage.objects o where o.bucket_id = b.id);
exception when others then
  raise notice 'bucket interview-files laissé en place : %', sqlerrm;
end $$;

drop table if exists public.interview_attempt;
drop table if exists public.interview_file;
drop table if exists public.interview_resource;
drop table if exists public.interview_answer;
drop table if exists public.interview_exercise;
drop table if exists public.interview;
drop function if exists public.interview_application_owner();
drop function if exists public.interview_row_cap();
drop function if exists public.interview_attempt_keep_recent();

notify pgrst, 'reload schema';
