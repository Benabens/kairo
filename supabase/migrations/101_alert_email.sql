-- =============================================================================
-- 101 — L'e-mail du jour : chaque compte le demande (ou pas)
-- =============================================================================
-- Jusqu'ici l'alerte e-mail (scraper/alerts.py) ne partait qu'au compte du scan, le
-- propriétaire. Elle s'ouvre à tous les comptes, à une condition : le compte l'a demandée.
--
--   profile.alert_email   vrai = ce compte reçoit l'e-mail de ses offres récentes qui
--                         atteignent son seuil (`alert_threshold`). FAUX PAR DÉFAUT :
--                         personne ne reçoit un e-mail qu'il n'a pas demandé.
--
-- Le compte du propriétaire la recevait déjà : il la garde (posée une fois, à la création
-- de la colonne — rejouer cette migration ne rallume rien qu'il aurait éteint depuis).
--
-- Additive. La RLS de `profile` (ligne du compte) couvre la colonne : chacun règle la
-- sienne. Avant cette migration, le scraper n'écrit qu'au compte du scan, comme avant
-- (`alerts.subscribers`) ; l'app, elle, ne se déploie qu'après (elle écrit la colonne).
-- Retour arrière : supabase/rollback/101_alert_email_down.sql.
-- =============================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profile'
                    and column_name = 'alert_email') then
    alter table public.profile add column alert_email boolean not null default false;
    update public.profile set alert_email = true
     where user_id = (select public.kairo_owner_id());
  end if;
end $$;

comment on column public.profile.alert_email is
  'Le compte a demandé l''e-mail du jour (offres récentes au-dessus de son seuil). Faux par défaut.';

notify pgrst, 'reload schema';
