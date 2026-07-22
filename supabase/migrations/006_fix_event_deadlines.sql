-- Correction qualité #1 : le DÉBUT d'un événement/conférence n'est pas une date
-- limite. Les sources custom mettaient `deadline` = date de début, ce qui noyait
-- la page « Aujourd'hui » de fausses échéances à 0 jour. On ne garde une deadline
-- QUE si la source fournit une vraie date limite (CFP pour une conférence).
-- (Devpost n'est pas touché : sa deadline = fin de la période de soumission,
-- une vraie date limite.)

-- MLH : aucune date limite d'inscription fournie → NULL (la date reste en desc).
update opportunity set deadline = null where source = 'custom:mlh';

-- confs.tech : la deadline valait le début de conférence. On repart de NULL puis
-- on restaure uniquement le CFP encore ouvert, extrait de la description
-- (« CFP ouvert jusqu'au YYYY-MM-DD » n'y figure que si le CFP était ouvert).
update opportunity set deadline = null where source = 'custom:confs.tech';

update opportunity
   set deadline = (substring(description from 'CFP ouvert jusqu''au (\d{4}-\d{2}-\d{2})'))::date
 where source = 'custom:confs.tech'
   and description ~ 'CFP ouvert jusqu''au \d{4}-\d{2}-\d{2}'
   and (substring(description from 'CFP ouvert jusqu''au (\d{4}-\d{2}-\d{2})'))::date >= current_date;
