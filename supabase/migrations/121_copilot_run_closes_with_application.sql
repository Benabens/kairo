-- 121 — Un remplissage du copilote se ferme quand sa candidature est posée « envoyée »,
-- même à la main (test réel du 17/10, point 36).
--
-- Constat : le panneau « À reprendre » listait des candidatures déjà envoyées (Datadog, Stripe,
-- Palantir…) : l'envoi n'avait pas été vu par l'extension (rechargée entre-temps, point 28), Ben
-- avait corrigé le statut à la main, le remplissage restait vivant.
--
-- Règle : quand une candidature quitte « saved » (applied, followed_up, replied, interview,
-- offer, rejected, ghosted), son remplissage vivant se ferme :
--   - « review » ou « unconfirmed » (formulaire rempli, envoi pas vu) → « submitted » ;
--   - tout autre état vivant (pas allé au bout avec le copilote) → « abandoned ».
-- « ignored » (elle n'y va pas) → « abandoned ». Retour à « saved » : rien ne se rouvre.
-- Additive : un déclencheur et un rattrapage des remplissages déjà dans ce cas. Rien ne
-- change pour la candidature elle-même (`copilot_mark_submitted` la pose déjà « applied » ;
-- son remplissage est alors déjà « submitted » : aucune ligne touchée).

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
  -- Seul chemin vers « submitted » hors de copilot_mark_submitted (garde de la 080).
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run
     set state = case
                   when new.status <> 'ignored' and state in ('review', 'unconfirmed')
                     then 'submitted'
                   else 'abandoned'
                 end,
         blocked_reason = null,
         submitted_at = case
                          when new.status <> 'ignored' and state in ('review', 'unconfirmed')
                            then coalesce(submitted_at, now())
                          else submitted_at
                        end
   where application_id = new.id
     and user_id = new.user_id
     and state not in ('submitted', 'abandoned');
  perform set_config('kairo.copilot_submit', '', true);
  return new;
end $$;
revoke all on function public.copilot_run_close_with_application() from public, anon;

drop trigger if exists copilot_run_close_with_application on public.application;
create trigger copilot_run_close_with_application
  after update of status on public.application
  for each row execute function public.copilot_run_close_with_application();

-- Rattrapage : les remplissages restés vivants sur une candidature déjà sortie de « saved ».
do $$
begin
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run r
     set state = case
                   when a.status <> 'ignored' and r.state in ('review', 'unconfirmed')
                     then 'submitted'
                   else 'abandoned'
                 end,
         blocked_reason = null,
         submitted_at = case
                          when a.status <> 'ignored' and r.state in ('review', 'unconfirmed')
                            then coalesce(r.submitted_at, now())
                          else r.submitted_at
                        end
    from public.application a
   where a.id = r.application_id
     and a.status <> 'saved'
     and r.state not in ('submitted', 'abandoned');
  perform set_config('kairo.copilot_submit', '', true);
end $$;
