# Plusieurs comptes — appliquer les migrations 030 → 036

Contrat : `docs/TENANCY.md`. Fichiers : `supabase/migrations/030…036`, retours arrière
`supabase/rollback/03x_*_down.sql`. Répétées sur Postgres 17 local (montée, descente, remontée,
avec données) : `scraper/tests/test_tenancy_db.py`, `test_tenancy_transition_db.py`.

## Étape A — 030, 031, 032, 033, 034 (additives, à tout moment)

Compatibles avec le code en prod, quel que soit le commit déployé depuis la 028 : l'app, le
scraper, les scripts du Mac et le bypass de développement continuent de marcher sans changement.
Dans l'ordre, sans en sauter. Prérequis : Postgres ≥ 15 (vue `security_invoker`).

Avant la 030, noter :

```sql
select (select count(*) from public.application)                               as candidatures,
       (select count(*) from public.activity)                                  as journal,
       (select count(*) from public.application_event)                         as etapes,
       (select count(*) from public.profile)                                   as profils,
       (select count(*) from public.opportunity)                               as offres,
       (select count(*) from public.opportunity where score is not null)       as notees,
       (select count(*) from public.opportunity where fit_verdict is not null) as eligibilite,
       (select count(*) from public.opportunity where source = 'custom:manual') as ajouts_manuels,
       (select id from auth.users where lower(email) = lower('<adresse du propriétaire, voir SECRETS.local.md>')) as compte_de_ben;
```

`compte_de_ben` doit valoir `18142fb3-2c50-439b-b672-07f75ea2f332` (sinon la 030 s'arrête d'elle-même).

Après la 034, les mêmes nombres, rattachés à Ben, et aucun écart :

```sql
select (select count(*) from public.application where user_id = public.kairo_owner_id())       as candidatures,
       (select count(*) from public.activity where user_id = public.kairo_owner_id())          as journal,
       (select count(*) from public.application_event where user_id = public.kairo_owner_id()) as etapes,
       (select count(*) from public.profile where user_id = public.kairo_owner_id())           as profils,
       (select count(*) from public.opportunity)                                                as offres,
       (select count(*) from public.opportunity_user where user_id = public.kairo_owner_id() and score is not null)       as notees,
       (select count(*) from public.opportunity_user where user_id = public.kairo_owner_id() and fit_verdict is not null) as eligibilite,
       (select count(*) from public.opportunity where added_by = public.kairo_owner_id())      as ajouts_manuels,
       (select count(*) from public.opportunity_user where user_id <> public.kairo_owner_id())  as lignes_d_un_autre_compte,  -- 0
       (select count(*) from public.opportunity o
          left join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = public.kairo_owner_id()
         where (o.score, o.score_reason, o.score_version, o.rule_action, o.fit_verdict, o.alerted_at)
               is distinct from (ou.score, ou.score_reason, ou.score_version, ou.rule_action, ou.fit_verdict, ou.alerted_at)
           and (o.score is not null or o.rule_action is not null or o.fit_verdict is not null or o.alerted_at is not null)) as ecarts,  -- 0
       (select signup_open from public.kairo_config)                                            as inscriptions_ouvertes;      -- false
```

Puis ouvrir l'app en prod (Inbox, Pipeline, une fiche, Réglages) : rien ne doit avoir changé.
Mesurer `inbox_view` sous le rôle `authenticated` (local, 20 000 offres synthétiques : 40-50 ms,
`inbox_counts` 11 ms — même ordre qu'avant).

## Étape B — le code

Fusion de `tenancy` dans main, déploiement de l'app, puis **mettre à jour le checkout du Mac**
(`~/Projects/kairo`, d'où tournent `kairo-nightly` et `kairo-llm-worker`). La CI (scrape 06:00 UTC)
suit main.

## Étape C — 035 puis 036 (NON additives)

- **035** : seulement quand l'app en prod, la CI et le Mac tournent tous sur le code de l'étape B.
  Un script d'avant écrirait sa note dans `opportunity` : elle ne serait plus recopiée. Requête
  `ecarts` ci-dessus à relancer juste avant — elle montre alors les notes écrites par le nouveau
  code (attendu), pas un manque.
  Elle rend aussi illisibles pour un compte les colonnes de note restées dans `opportunity`
  (lecture colonne par colonne) : après elle, `select * from opportunity` par l'API d'un compte
  est refusé — le code de l'étape B ne le fait nulle part.
- **036** : sauvegarde `pg_dump` avant. Elle vérifie elle-même que chaque lecture de Ben est dans
  `opportunity_user` et s'arrête sinon.
- La 035 **et** la 036 doivent être passées **avant** d'ouvrir les inscriptions. Annuler la 036 ou
  la 035 quand d'autres comptes existent : lire d'abord l'en-tête du fichier de retour arrière.

## Ouvrir les inscriptions (chantier 5, feu vert de Ben)

```sql
update public.kairo_config set signup_open = true;   -- la base d'abord
```
puis `KAIRO_SIGNUP_OPEN=1` dans Vercel et redéploiement. Refermer : l'inverse.

## Retour arrière

Dans l'ordre inverse, un fichier par migration : `036_…_down` (recrée les colonnes, y recopie les
lectures de Ben), `035`, `034`, `033`, `032`, `031`, `030`. Les en-têtes disent ce que chacun perd
(à partir de la 031 : les données des comptes autres que Ben).
