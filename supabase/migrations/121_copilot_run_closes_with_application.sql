-- =============================================================================
-- 121 — Un remplissage du copilote se ferme quand sa candidature quitte « saved », même à la
--       main (test réel du 17/10, point 36).
--
-- Constat : le panneau « À reprendre » listait des candidatures déjà envoyées (Datadog, Stripe,
-- Palantir…) : l'envoi n'avait pas été vu par l'extension (rechargée entre-temps, point 28), Ben
-- avait corrigé le statut à la main, le remplissage restait vivant.
--
-- Règle : quand une candidature quitte « saved » (applied, followed_up, replied, interview,
-- offer, rejected, ghosted, ignored), son remplissage vivant passe « abandoned » — terminal,
-- hors de « À reprendre ». Jamais « submitted » : « envoyée » veut dire « confirmation vue par
-- le copilote » (garde de la 080, `copilot_mark_submitted` seul) et les taux par plateforme
-- (093) le lisent ainsi ; un statut posé à la main ne le prouve pas. Retour à « saved » : rien ne
-- se rouvre. `copilot_mark_submitted` n'est pas touchée : quand elle pose « applied », son
-- remplissage est déjà « submitted », aucune ligne ne bouge.
--
-- Suppose : 080 (copilot_run, garde, index unique `copilot_run_one_live` sur les remplissages
-- vivants, qui sert ce déclencheur).
-- Additive : un déclencheur et un rattrapage, une fois, des remplissages déjà dans ce cas.
-- Retour arrière : supabase/rollback/121_copilot_run_closes_with_application_down.sql (le
-- rattrapage, lui, ne se défait pas : les remplissages fermés restent fermés).
-- =============================================================================

create or replace function public.copilot_run_close_with_application()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.status is not distinct from old.status or new.status = 'saved' then
    return new;
  end if;
  update public.copilot_run
     set state = 'abandoned', blocked_reason = null
   where application_id = new.id
     and user_id = new.user_id
     and state not in ('submitted', 'abandoned');
  return new;
end $$;
revoke all on function public.copilot_run_close_with_application() from public, anon;

drop trigger if exists copilot_run_close_with_application on public.application;
create trigger copilot_run_close_with_application
  after update of status on public.application
  for each row execute function public.copilot_run_close_with_application();

-- Rattrapage : les remplissages restés vivants sur une candidature déjà sortie de « saved ».
update public.copilot_run r
   set state = 'abandoned', blocked_reason = null
  from public.application a
 where a.id = r.application_id
   and a.user_id = r.user_id
   and a.status <> 'saved'
   and r.state not in ('submitted', 'abandoned');
