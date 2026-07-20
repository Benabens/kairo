-- Chantier 3 (étape 4) : alertes email — une offre n'est alertée qu'UNE fois.
-- `alerted_at` est posé par le scraper (service_role) au moment de l'envoi réel ;
-- en mode simulation (pas de RESEND_API_KEY) il reste NULL, l'offre sera
-- alertée quand la clé existera.

alter table opportunity add column if not exists alerted_at timestamptz;

create index if not exists opportunity_unalerted_idx
  on opportunity (score desc) where alerted_at is null;
