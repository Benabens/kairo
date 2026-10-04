# Sécurité et préparation à l'exploitation — 2 octobre 2026

Ce document est un **plan vérifiable**, pas le compte rendu d'actions en production. Aucun
déploiement, changement d'infrastructure, migration live, appel payant ou accès à des données
réelles n'a été effectué pendant cet audit. Le produit reste mono-utilisateur, inscriptions
fermées, et Stripe reste en test.

## Constats et limites de preuve

- Une configuration normale Supabase renvoie l'anonyme vers `/login` (redirection 307 observée
  par les audits précédents). Ce comportement n'est **pas** présenté comme une preuve
  d'exploitabilité ou de compromission de la production.
- Sans configuration Supabase, le middleware conserve le mode fixtures. La route coûteuse
  `/api/reseau/extract` possède désormais sa propre autorisation : 401 avant lecture des fixtures
  et avant Gemini. Les fixtures restent accessibles uniquement avec le bypass local explicite,
  afin de permettre une reproduction sans données réelles.
- La Capture transmet à Gemini la note saisie et un roster limité de contacts (noms, postes,
  affiliations, tags et slugs) afin de produire un brouillon. La clé reste serveur. Cela décrit
  le flux technique et les catégories de données ; cela ne vaut ni analyse d'impact ni validation
  juridique. Ne pas coller de secrets dans une note.
- Les en-têtes applicatifs ajoutent CSP, anti-framing, politique de referrer et `nosniff`.
  HSTS reste fourni par la plateforme. La CSP autorise encore scripts et styles inline pour la
  compatibilité Next.js App Router ; une CSP à nonce serait un durcissement ultérieur.

## Checklist avant exploitation (lecture seule d'abord)

1. **Version Postgres.** Relever `select version();` et la version annoncée dans le Dashboard.
   L'instance a été observée en **17.6 le 02/10/2026**. Vérifier dans le bulletin officiel
   PostgreSQL que **17.11** est bien la maintenance applicable, puis suivre la procédure de mise
   à niveau Supabase avec fenêtre, sauvegarde et retour arrière documentés. Ne pas lancer la
   maintenance sur la seule base de ce document.
2. **Sauvegarde et restauration.** Identifier RPO/RTO, propriétaire et canal d'alerte. Produire un
   dump chiffré selon le plan retenu, contrôler `pg_restore --list`, puis restaurer dans une base
   isolée et comparer migrations, comptes de lignes et contraintes. Une sauvegarde jamais
   restaurée n'est pas une preuve de reprise.
3. **Surveillance.** Alerter au minimum sur 5xx, latence, saturation des connexions, espace disque,
   échecs Auth/PostgREST, erreurs des workers et volume/coût LLM. Effectuer un test synthétique
   authentifié sans données personnelles et tester le chemin d'escalade.
4. **Fonctions SQL.** Inventorier avant toute correction :

   ```sql
   select n.nspname, p.proname, p.prosecdef,
          coalesce(array_to_string(p.proconfig, ', '), '(unset)') as settings,
          pg_get_userbyid(p.proowner) as owner
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'reseau')
   order by 1, 2;
   ```

   Pour chaque fonction `security definer`, exiger un `search_path` fixe et minimal, des objets
   qualifiés, un contrôle explicite d'identité et des grants justifiés. Examiner aussi les
   fonctions signalées « mutable search_path », y compris les triggers internes, sans conclure
   qu'elles sont toutes exploitables. Tester owner, autre utilisateur et anonyme sur une base
   isolée.
5. **Grants RPC.** Exporter `information_schema.routine_privileges` et rapprocher chaque droit de
   son appelant. Ne pas révoquer globalement `anon` : les RPC de billing peuvent l'utiliser
   intentionnellement avec un jeton interne et leurs propres contrôles. Toute modification doit
   être une migration reviewable, testée localement puis appliquée séparément avec accord.

## Preuves locales attendues

- `POST /api/reseau/extract` sans Supabase, avec une configuration LLM factice : 401 et aucun
  transport LLM contacté.
- Même requête avec `DEV_SKIP_AUTH=true`, `NODE_ENV` hors production et `Host: localhost` :
  réponse fixtures/fallback, sans clé LLM.
- Build Next.js, tests unitaires, puis inspection des en-têtes sur `/login` et une route 307.
- Tests SQL embarqués avant toute proposition de migration ; aucune migration live dans ce lot.
