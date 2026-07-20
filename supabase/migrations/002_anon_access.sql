-- Étape 3 : le front n'a pas encore d'auth — il lit et écrit via la clé anon.
-- Accès minimal pour l'app : lecture partout, écriture uniquement sur le suivi
-- (application + activity) et la mise à jour du profil. Les tables alimentées
-- par le scraper (opportunity, scrape_run) restent en écriture service_role.
-- À restreindre à l'arrivée de l'auth (étape 4+) : remplacer anon par
-- authenticated et scoper par user_id.

-- Lecture (les 5 tables)
do $$
declare t text;
begin
  foreach t in array array['profile','opportunity','application','activity','scrape_run'] loop
    execute format('drop policy if exists %I on %I', t || '_anon_select', t);
    execute format(
      'create policy %I on %I for select to anon using (true)',
      t || '_anon_select', t);
  end loop;
end $$;

-- application : like / ignorer / déplacement kanban / notes / undo
drop policy if exists application_anon_insert on application;
create policy application_anon_insert on application
  for insert to anon with check (true);

drop policy if exists application_anon_update on application;
create policy application_anon_update on application
  for update to anon using (true) with check (true);

drop policy if exists application_anon_delete on application;
create policy application_anon_delete on application
  for delete to anon using (true);

-- activity : timeline (status_change, notes)
drop policy if exists activity_anon_insert on activity;
create policy activity_anon_insert on activity
  for insert to anon with check (true);

-- profile : formulaire de réglages
drop policy if exists profile_anon_update on profile;
create policy profile_anon_update on profile
  for update to anon using (true) with check (true);
