# Supprimer ou exporter un compte, sur demande

Les CGU (§ 2) et la politique de confidentialité (§ 7-8) promettent la suppression du compte
sur simple e-mail, données effacées sous 30 jours, et une réponse à toute demande RGPD sous
un mois.

**Trois chemins, une seule procédure** (`app/src/lib/account-delete.ts`, chantier compte-legal,
05/12/2026) : abonnement résilié tout de suite (Stripe), client Stripe supprimé, fichiers des
cinq buckets effacés, données et compte effacés (`kairo_account_erase`, migration 240), e-mail
« Ton compte Kairo est supprimé » à l'adresse du compte. Une étape qui échoue arrête tout avant
l'effacement (« Rien n'a été effacé de ton compte »).

1. **La personne, dans l'app** : Réglages › Compte & abonnement › *Supprimer mon compte…* (ou la
   page d'abonnement, ouverte sans abonnement). Elle retape l'adresse de son compte (casse et
   espaces ignorés) ; route `/api/account/delete` → `deleteOwnAccount`.
2. **Le propriétaire, page admin** (chantier admin-backoffice) : `deleteAccountAsOwner(sb, uid)`
   (`app/src/lib/account-delete-server.ts`), depuis la session de Ben, à la demande écrite de la
   personne. `kairo_owner_delete_begin` ouvre une fenêtre de 15 minutes pour CE compte : les
   politiques Storage `owner_deletion_*` ne donnent ses fichiers au propriétaire que pendant
   cette fenêtre ; `kairo_delete_account_as_owner` refuse hors fenêtre. Jamais de service-role.
3. **À la main** (repli, si l'app est en panne) : la procédure ci-dessous.

Journal : `public.account_deletion` (`account_id`, `self` / `owner`, début, fin), fermé à l'API,
sans donnée personnelle ; il survit au compte. Le compte propriétaire est refusé partout.

La résiliation porte le commentaire `kairo:account-deleted` : le webhook n'envoie donc pas
l'e-mail « abonnement terminé » en plus de celui de la suppression.

## Procédure à la main (repli)

Par Ben ou Cowork, compter dix minutes.

## 0. Vérifier la demande

La demande doit venir de **l'adresse du compte** (répondre à cette adresse pour confirmer, si
elle arrive d'ailleurs). Noter la date de réception : le délai court à partir d'elle.

```sql
select id, email, created_at, last_sign_in_at from auth.users where lower(email) = lower('<adresse>');
```

Garder l'`id` : c'est `<uid>` dans la suite.

## 1. Export (si la personne le demande, ou avant une suppression qu'elle pourrait regretter)

Depuis la 223, la personne exporte tout elle-même : « Exporter mes données » (Réglages › Compte &
abonnement), abonné ou non — 78 tables, liens vers tous ses fichiers ; la liste fait foi dans
`kairo_account_export_catalog()`. Le SQL ci-dessous, PARTIEL (15 tables), ne sert que si l'app est
en panne : dans l'éditeur SQL de Supabase, une ligne JSON par table ; copier le résultat dans un
fichier envoyé à l'adresse du compte.

```sql
select jsonb_build_object(
  'profil',        (select jsonb_agg(to_jsonb(t)) from public.profile t where user_id = '<uid>'),
  'candidatures',  (select jsonb_agg(to_jsonb(t) - 'dossier_hash') from public.application t where user_id = '<uid>'),
  'journal',       (select jsonb_agg(to_jsonb(t)) from public.activity t where user_id = '<uid>'),
  'etapes',        (select jsonb_agg(to_jsonb(t)) from public.application_event t where user_id = '<uid>'),
  'notes',         (select jsonb_agg(to_jsonb(t)) from public.opportunity_user t where user_id = '<uid>'),
  'offres_privees',(select jsonb_agg(to_jsonb(t)) from public.opportunity t where added_by = '<uid>'),
  'profil_candidat',(select jsonb_agg(to_jsonb(t)) from public.apply_profile t where user_id = '<uid>'),
  -- 'reponses_retenues' (copilot_answer) : table du copilote, retirée par la 234 — ligne à garder tant qu'elle n'est pas appliquée.
  'reponses_retenues',(select jsonb_agg(to_jsonb(t)) from public.copilot_answer t where user_id = '<uid>'),
  'reglages_pipeline',(select jsonb_agg(to_jsonb(t)) from public.pipeline_pref t where user_id = '<uid>'),
  'a_faire',       (select jsonb_agg(to_jsonb(t)) from public.todo t where user_id = '<uid>'),
  'contacts',      (select jsonb_agg(to_jsonb(t) - 'search_tsv') from reseau.person t where owner_id = '<uid>'),
  'organisations', (select jsonb_agg(to_jsonb(t)) from reseau.organization t where owner_id = '<uid>'),
  'echanges',      (select jsonb_agg(to_jsonb(t) - 'search_tsv') from reseau.interaction t where owner_id = '<uid>'),
  'abonnement',    (select jsonb_agg(to_jsonb(t)) from public.subscription t where user_id = '<uid>'),
  'usage_ia',      (select jsonb_agg(to_jsonb(t)) from public.llm_usage t where user_id = '<uid>')
) as export;
```

Les réponses sensibles du profil candidat (`apply_profile_secret`) sont chiffrées : elles se
relisent dans l'app, connecté à ce compte — pas depuis la base. Les fichiers (CV, lettre,
captures des essais) se téléchargent dans Supabase → Storage, dossiers `<uid>/` des
compartiments `apply-documents` et `apply-captures`.

## 2. Suppression — dans cet ordre

1. **Stripe** (si `subscription.stripe_customer_id` n'est pas vide) : dashboard → Clients →
   le client → annuler l'abonnement tout de suite, puis *Supprimer le client*. Les factures
   déjà émises restent chez Stripe (obligation comptable, dix ans) : c'est écrit dans la
   politique de confidentialité.
2. **Fichiers** — ils ne partent PAS avec le compte : Supabase → Storage → `apply-documents`,
   `apply-captures`, `cv-adapted`, `interview-files`, `skill-post-images` → supprimer le dossier
   `<uid>`.
3. **Le compte** : Supabase → Authentication → Users → le compte → *Delete user*. Toutes ses
   lignes partent en cascade (profil, candidatures, journal, notes, offres privées, profil
   candidat et réponses chiffrées, réseau, jobs et usage d'IA, abonnement, compteurs).
4. **Vérifier** : la requête de l'étape 0 ne rend plus rien, et

   ```sql
   select (select count(*) from public.application where user_id = '<uid>')
        + (select count(*) from reseau.person where owner_id = '<uid>')
        + (select count(*) from storage.objects where name like '<uid>/%') as reste;  -- 0
   ```
5. **Répondre** à la personne : compte et données supprimés le JJ/MM ; les sauvegardes
   chiffrées de la base s'effacent d'elles-mêmes sous 14 jours (`docs/BACKUP.md`).

Ne jamais supprimer le compte de Ben (`public.kairo_owner_id()`) : le scan quotidien et les
workers du Mac écrivent pour lui.

## Ce que cette procédure ne couvre pas

- **Sentry** ne reçoit qu'un identifiant technique, pas d'e-mail : rien à y effacer.
- **Resend** garde l'historique des e-mails envoyés (adresse comprise) selon sa propre
  durée ; à supprimer dans Resend → Emails si la personne le demande expressément.
- Un compte supprimé peut se réinscrire avec la même adresse : il repart de zéro, première
  notation comprise. Si cela devenait un moyen de contourner les quotas, garder une trace
  hachée de l'adresse (à décider, non fait).
