-- Retour arrière de la 101 : l'adhésion à l'e-mail du jour disparaît. Le scraper retombe
-- alors sur le seul compte du scan (`alerts.subscribers`). À faire APRÈS avoir remis en
-- ligne une app qui n'écrit pas la colonne.
alter table public.profile drop column if exists alert_email;

notify pgrst, 'reload schema';
