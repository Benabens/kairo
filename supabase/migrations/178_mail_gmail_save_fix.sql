-- =============================================================================
-- 178 — `mail_gmail_save` : l'UPDATE du compteur porte un WHERE (bug de prod du 22/10/2026)
--
-- En prod, « Connecter Gmail » échouait (journal `mail.gmail.save_refused`, code 21000) : la 177
-- incrémente `kairo_config.mail_gmail_granted` par un UPDATE sans WHERE, que pg-safeupdate de
-- Supabase refuse dans toute requête venue de l'API — fonctions `security definer` comprises
-- (« UPDATE requires a WHERE clause »). `kairo_config` n'a qu'une ligne : `where true` dit
-- explicitement « toutes », ce que safeupdate accepte.
--
-- Corrigé à la main en prod par Cowork le 22/10 (create or replace, vérifié dans pg_proc) ; cette
-- migration en est la copie à l'identique, pour que le dépôt et toute base rejouée disent la même
-- chose. Le corps est celui de la 177 (version de la PR #81, relue) avec ce seul changement.
-- Garde-fou pour la suite : scraper/tests/test_safeupdate_db.py (aucune fonction des schémas
-- public / reseau n'a d'UPDATE ou de DELETE sans WHERE).
--
-- Suppose : 177. Rejouable (create or replace, même signature, mêmes droits). Additive.
-- Retour arrière : supabase/rollback/178_mail_gmail_save_fix_down.sql (sans objet).
-- =============================================================================

create or replace function public.mail_gmail_save(p_address text, p_token_sealed text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_cap integer;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Connexion requise.';
  end if;
  if not public.kairo_has_access() then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : abonne-toi pour continuer.';
  end if;
  -- Un verrou : deux connexions simultanées ne passent pas toutes deux sous le plafond.
  perform pg_advisory_xact_lock(hashtextextended('mail_gmail_cap', 177));
  if not exists (select 1 from public.mail_gmail_ever e where e.user_id = v_uid) then
    select c.mail_gmail_cap into v_cap from public.kairo_config c limit 1;
    if (select c.mail_gmail_granted from public.kairo_config c limit 1) >= coalesce(v_cap, 0) then
      -- Un code à lui (`KG001`) : l'app le reconnaît sans lire le message.
      raise exception using errcode = 'KG001',
        message = 'La connexion Gmail est complète pour l''instant : utilise l''adresse de suivi.';
    end if;
    insert into public.mail_gmail_ever (user_id) values (v_uid);
    update public.kairo_config set mail_gmail_granted = mail_gmail_granted + 1 where true;
  end if;
  -- Une AUTRE boîte que celle déjà connectée : son passé reste à lire — rattrapage et curseur de
  -- lecture repartent de zéro. La même boîte : le rattrapage déjà fait est gardé.
  if exists (select 1 from public.mail_gmail g
              where g.user_id = v_uid
                and lower(coalesce(g.address, '')) is distinct from lower(coalesce(btrim(p_address), ''))) then
    delete from public.mail_gmail g where g.user_id = v_uid;
    update public.mail_source s set cursor_at = null, updated_at = now()
     where s.user_id = v_uid and s.channel = 'gmail';
  end if;
  insert into public.mail_gmail (user_id, address, token_sealed, backfill_since)
  values (v_uid, left(nullif(btrim(p_address), ''), 320), p_token_sealed, public.mail_gmail_season_start())
  on conflict (user_id) do update set
    address = excluded.address,
    token_sealed = excluded.token_sealed,
    error = null,
    reconnect = false,
    updated_at = now();
  perform public.mail_gmail_job(v_uid);
end $$;

revoke all on function public.mail_gmail_save(text, text) from public, anon, service_role;
grant execute on function public.mail_gmail_save(text, text) to authenticated;

notify pgrst, 'reload schema';
