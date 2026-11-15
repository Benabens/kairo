# Audit backend du 15/11/2026

## Résultat

1. **Mac / réseau / propriétaire.** Le nightly attendait 600 s puis exécutait quand même toutes
   les étapes ; le worker validait `ALLOWED_EMAIL` avant la première lecture de base. L'adresse des
   runs des 08–10/11 venait du repli `app/.env.local` de `routing.owner_email()`, non de
   `scraper/.env`. Le nightly sort maintenant 75 sans réseau et launchd le rejoue à 08:30, 11:30,
   14:30 et 17:30. `owner_identity.py` résout le compte par `kairo_owner_id()` puis `kairo_users`.
   Le worker Mac tourne en continu, survit au DNS indisponible et reprend toutes les 15 minutes.
2. **Test dossier.** `inbox_standing_209`, ancienne implémentation conservée par la 212, est ajoutée
   aux exceptions strictes : elle est `security invoker` comme `inbox_standing`.
3. **Advisors.** La migration 213 fixe `search_path = ''` sur les neuf fonctions signalées, retire
   `EXECUTE` anon/authenticated de `billing_apply` v1 (l'app essaie v2 puis ne garde v1 que comme
   compatibilité avant migration), et ajoute les cinq index FK demandés. Tous les objets des corps
   sont qualifiés ; `pg_catalog` reste implicitement accessible.
4. **Sources.** Les fixtures enregistrées des parseurs Citadel/Meta passent (39 tests avec HTTP
   rejoué), mais ne reproduisent pas les nouvelles réponses de production (`ParseError` / bloc
   `JobPosting` disparu). Sans nouvelle réponse conforme et sans contourner de défi, les deux
   Citadel et Meta passent en non couvert (`enabled: false`). Old Mission est éteinte : son board
   Greenhouse répond 404 quotidiennement.
5. **Deadlines.** `offers_health head` appelle la RPC 213 qui expire toute offre dont
   `deadline < today` avec `deadline_passed`. L'Inbox excluait déjà toutes les lignes `expired_at` :
   les 649 lignes ne sont donc plus proposées « à candidater » après la prochaine passe.
6. **Données personnelles.** Les scripts d'ouverture résolvent le propriétaire en base ; aucune
   adresse n'est codée en dur. Le JWT/cookie/IP de la fixture tal.net est remplacé par une valeur
   factice ; le test de détection du défi reste vert.
7. **Dépendances.** `npm audit fix` n'a produit aucun changement compatible avec Next 15. Il reste
   10 avis (3 high, 7 moderate) : PostCSS reste enfermé dans Next et exige `--force` vers Next 16 ;
   les autres sont transitifs (`browserslist`, `baseline-browser-mapping`, Sentry/glob/minimatch,
   `source-map-js`) malgré le fix non cassant.
8. **Amazon Dublin.** L'état existe parce qu'une écriture ultérieure pouvait remettre `status`
   à `saved` sans remettre `current_step`; le chemin Courrier incomplete le fait correctement,
   mais aucun invariant de table ne protégeait les autres écritures. Le trigger 213 ramène toute
   insertion/mise à jour `saved` sur `wishlist`.

## Après fusion (Cowork uniquement)

```sql
-- 1. Appliquer supabase/migrations/213_audit_backend_hardening.sql.
-- 2. Réparer l'unique ligne constatée (WHERE explicite).
update public.application
set current_step = 'wishlist'
where id = '8a2c2ffd-8685-4eb8-96ae-47fa3024ae74'
  and status = 'saved' and current_step = 'sent';
```

Recopier/recharger les deux plist versionnées dans `~/Library/LaunchAgents`, puis lancer une fois
le nightly lorsque le réseau est disponible. Ne pas appliquer la migration depuis cette branche.

## Validation

- `uv run ruff check ...` : vert.
- Tests ciblés scraper, parseurs enregistrés et dossier RLS : verts.
- `tests/pg/embedded.sh` sur Postgres isolé : migration 213 chargée ; les neuf `search_path`
  constatés, et `saved/sent` devient `saved/wishlist`.
- `npm audit --omit=dev` : 10 avis restants, détaillés ci-dessus.
