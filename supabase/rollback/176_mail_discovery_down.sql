-- Retour arrière de la 176 (candidatures trouvées dans les e-mails). Les candidatures déjà
-- créées RESTENT (cartes, étapes, offres privées) : seul leur lien vers le message qui les a
-- trouvées est perdu. Les candidatures trouvées encore « à vérifier » quittent le journal (sans
-- employeur, une ligne du courrier n'a plus de sens). Le code de l'app et des workers tolère
-- l'absence de la 176 : un message rattaché à rien redevient oublié.
drop function if exists public.mail_found_undo(uuid);
drop function if exists public.mail_found_add_all();
drop function if exists public.mail_found_add(uuid, text, text);
drop function if exists public.mail_found_guard();
drop function if exists public.mail_discover(uuid, jsonb);
drop function if exists public.mail_found_create(uuid, text, text, text);
drop function if exists public.mail_same_candidature(uuid, text[], text, uuid, timestamptz, text);
drop function if exists public.mail_offers_of(uuid, text, text[]);
drop function if exists public.mail_offer_visible(uuid, uuid);
drop function if exists public.mail_has_access(uuid);
drop function if exists public.mail_keys_of(uuid, text);
drop function if exists public.mail_is_internship(text);
drop function if exists public.mail_post_key(text);

delete from public.mail_message where found_company is not null and application_id is null;
update public.mail_message set why = null where why in ('no_title', 'other_post', 'limit');

drop index if exists public.mail_message_created_idx;
drop index if exists public.mail_message_found_idx;
alter table public.mail_message drop constraint if exists mail_message_found_check;
alter table public.mail_message drop constraint if exists mail_message_why_check;
alter table public.mail_message add constraint mail_message_why_check check (why is null or why in
  ('ambiguous', 'sender', 'domain', 'reading', 'not_live', 'not_sent', 'stale', 'offer'));
alter table public.mail_message
  drop column if exists created_opportunity,
  drop column if exists created_application,
  drop column if exists found_proof,
  drop column if exists found_offer,
  drop column if exists found_title,
  drop column if exists found_company;

notify pgrst, 'reload schema';
