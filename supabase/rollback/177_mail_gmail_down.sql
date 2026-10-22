-- Retour arrière de la 177 (« Connecter Gmail »). Les boîtes connectées sont OUBLIÉES : leurs
-- jetons scellés sont effacés de la base sans être révoqués chez Google (à faire avant, par
-- « Déconnecter » ou depuis https://myaccount.google.com/permissions). Le journal du courrier et
-- les candidatures restent. Le type de job `mail_gmail` reste admis par `llm_job_kind_check`
-- (inoffensif) ; ses jobs en file sont retirés. L'app dit que la connexion n'est pas ouverte.
delete from public.llm_job where kind = 'mail_gmail' and status in ('queued', 'waiting');
drop function if exists public.mail_gmail_progress(uuid, timestamptz, boolean, integer, integer, text, text[]);
drop function if exists public.mail_gmail_enqueue();
drop function if exists public.mail_gmail_accounts();
drop function if exists public.mail_gmail_forget();
drop function if exists public.mail_gmail_save(text, text);
drop function if exists public.mail_gmail_slots();
drop function if exists public.mail_gmail_job(uuid);
drop function if exists public.mail_gmail_season_start();
drop table if exists public.mail_gmail;
delete from public.rate_limit_rule where scope = 'gmail_connect';
alter table public.kairo_config drop constraint if exists kairo_config_mail_gmail_cap_check;
alter table public.kairo_config drop column if exists mail_gmail_cap;

notify pgrst, 'reload schema';
