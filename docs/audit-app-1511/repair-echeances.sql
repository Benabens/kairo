-- Réparation ponctuelle des doublons constatés le 15/11/2026.
-- À relire puis exécuter manuellement en production par Ben/Cowork seulement.
-- Chaque mutation vise un UUID observé ; aucune règle de rapprochement flou.

-- AVANT : 3 HRT, 3 Birthright et 2 JPMorgan attendues.
select id, application_id, kind, title, company, due_day, due_at, duration_min,
       platform, source, source_key, quote
from public.echeance
where id in (
  '697ea2b6-1ba0-4203-bebc-49e604079460',
  '15bf9582-c385-40ec-90ca-2e2988edd06a',
  'e5245d0f-630d-4eed-a20d-41705749e384',
  '0ce7bfd0-a504-4396-995e-ba4dcb361055',
  'ef143b16-6a0a-4690-9aa5-3480ed2791fc',
  'e2ec91fd-7d0e-4fca-bc1d-2a0b1ff980ec',
  'e2a335b5-a32f-4863-80f2-3a5ee7378a51',
  'f91bfc48-4122-4c4f-9e89-ba1c23ad32b6'
)
order by company, created_at, id;

begin;

-- HRT : la première ligne e-mail garde sa preuve et récupère la durée précise de la saisie.
update public.echeance
set duration_min = 70
where id = '697ea2b6-1ba0-4203-bebc-49e604079460';

delete from public.echeance
where id = '15bf9582-c385-40ec-90ca-2e2988edd06a';

delete from public.echeance
where id = 'e5245d0f-630d-4eed-a20d-41705749e384';

-- JPMorgan : la ligne e-mail déjà rattachée garde sa source ; le libellé précis du rappel est
-- reporté dessus avant de retirer la saisie libre non rattachée.
update public.echeance
set title = 'test HackerRank',
    company = 'JPMorgan',
    note = 'Rappel reçu ; échéance sans date.'
where id = 'f91bfc48-4122-4c4f-9e89-ba1c23ad32b6';

delete from public.echeance
where id = 'e2a335b5-a32f-4863-80f2-3a5ee7378a51';

-- Birthright : la candidature « Birthright Israel » est la canonique. Les deux étapes et les
-- deux e-mails restent intacts et sont rattachés à elle avant suppression des cartes en trop.
update public.application_event
set application_id = '02899731-0518-47dd-b010-f7c517fa9af5'
where id = '2dd34ea3-ee1f-4d40-b426-3ef740bdf3f9';

update public.application_event
set application_id = '02899731-0518-47dd-b010-f7c517fa9af5'
where id = '6c16a76b-e70a-417d-a9bd-05cf6661d1e2';

update public.mail_message
set application_id = '02899731-0518-47dd-b010-f7c517fa9af5',
    created_application = '02899731-0518-47dd-b010-f7c517fa9af5'
where id = '148f3337-e71c-47dc-9603-cee999226d63';

update public.mail_message
set application_id = '02899731-0518-47dd-b010-f7c517fa9af5',
    created_application = '02899731-0518-47dd-b010-f7c517fa9af5'
where id = 'b07cab60-fb3f-4a01-8ccb-8eca9e9d4004';

delete from public.echeance
where id = 'ef143b16-6a0a-4690-9aa5-3480ed2791fc';

delete from public.echeance
where id = 'e2ec91fd-7d0e-4fca-bc1d-2a0b1ff980ec';

delete from public.application
where id = 'c44d94af-cd9d-4c8c-8059-38da10a3ddba';

delete from public.application
where id = '0ac4d9ba-db51-4855-8b87-d1f04edc49a8';

commit;

-- APRÈS : une échéance par groupe ; 3 étapes et 3 e-mails Birthright sur la carte canonique ;
-- aucune référence résiduelle vers les deux candidatures retirées.
select id, application_id, kind, title, company, due_day, due_at, duration_min,
       platform, source, source_key, quote
from public.echeance
where id in (
  '697ea2b6-1ba0-4203-bebc-49e604079460',
  '15bf9582-c385-40ec-90ca-2e2988edd06a',
  'e5245d0f-630d-4eed-a20d-41705749e384',
  '0ce7bfd0-a504-4396-995e-ba4dcb361055',
  'ef143b16-6a0a-4690-9aa5-3480ed2791fc',
  'e2ec91fd-7d0e-4fca-bc1d-2a0b1ff980ec',
  'e2a335b5-a32f-4863-80f2-3a5ee7378a51',
  'f91bfc48-4122-4c4f-9e89-ba1c23ad32b6'
)
order by company, created_at, id;

select 'application_event' as source, application_id, count(*) as rows
from public.application_event
where application_id in (
  '02899731-0518-47dd-b010-f7c517fa9af5',
  'c44d94af-cd9d-4c8c-8059-38da10a3ddba',
  '0ac4d9ba-db51-4855-8b87-d1f04edc49a8'
)
group by application_id
union all
select 'mail_message.application_id', application_id, count(*)
from public.mail_message
where application_id in (
  '02899731-0518-47dd-b010-f7c517fa9af5',
  'c44d94af-cd9d-4c8c-8059-38da10a3ddba',
  '0ac4d9ba-db51-4855-8b87-d1f04edc49a8'
)
group by application_id
union all
select 'mail_message.created_application', created_application, count(*)
from public.mail_message
where created_application in (
  '02899731-0518-47dd-b010-f7c517fa9af5',
  'c44d94af-cd9d-4c8c-8059-38da10a3ddba',
  '0ac4d9ba-db51-4855-8b87-d1f04edc49a8'
)
group by created_application
order by source, application_id;
