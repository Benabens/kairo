-- Retour arrière de 225 : la route de désinscription répond alors « indisponible » (503), rien d'autre.
drop function if exists public.kairo_alert_unsubscribe(text, uuid);
