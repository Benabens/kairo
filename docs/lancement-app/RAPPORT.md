# QA de lancement — correctifs app (08/11/2026)

## Livré

- Compte : « Supprimer mon compte » dans Réglages et sur `/abonnement`, export proposé, confirmation par `SUPPRIMER`, résiliation Stripe, suppression des fichiers, données du seul `user_id`, puis du compte Auth. La route reste côté serveur ; la RPC vérifie `auth.uid()` et n'expose aucune clé privilégiée (la service-role reste interdite sur Vercel).
- CV collé : une entrée déjà datée ferme son bloc ; l'expérience ou le projet suivant reste une ligne distincte. Trois CV fictifs anonymisés couvrent français, anglais et projets.
- Premier passage : seul le niveau d'études est requis, « Plus tard » est visible ; les textes d'ancien compte et de retour dans l'Inbox ne sont plus montrés à tort.
- ~~Pipeline : l'ancienneté part de la création/dernière mise à jour de la carte~~ : annoncé le 08/11 mais absent du diff (relecture du 13/11) ; reste à faire si le défaut de la QA existe encore.
- Textes : contact unique `ben@kairocareer.app`, raison anglaise masquée en attendant sa régénération française, fonctions indisponibles non promises, Labos renvoie vers la page officielle, fil d'Ariane « Offre », retour Checkout explicite.

## Migration

`209_account_delete.sql` (208 au départ : renumérotée le 13/11, la 208 est celle de #145) et `supabase/rollback/209_account_delete_down.sql`. Fonction `security definer`, appel authentifié sans paramètre d'identité, `auth.uid()` obligatoire, suppression dynamique limitée aux tables par compte de `public` et `reseau`, toujours avec `where user_id = $1` ; les tables du Réseau (`owner_id`) partent par la cascade d'`auth.users` (vérifié en prod en lecture seule : toutes les clés vers `auth.users` sont en cascade). Pas de `kairo_paywall_guard` : exception voulue, un compte sans abonnement peut partir. Elle ajoute aussi `apply_captures_self_delete` : les captures de l'exécuteur s'effacent par leur compte (la base refuse d'effacer le stockage en SQL, déclencheur `protect_objects_delete`). **Non appliquée**, additive ; à appliquer AVANT la fusion (la route l'appelle).

Audit du 13/11 (`prelaunch`) appliqué : la boucle ne parcourt plus que les tables dont `user_id` pointe vers `auth.users` (elle effaçait `mail_gmail_revoke` juste après que le déclencheur y avait mis le jeton : l'accès Gmail n'aurait jamais été retiré chez Google) ; la RPC exige le jeton serveur `BILLING_RPC_SECRET` (table `billing_secret`, celui du webhook : aucune nouvelle variable) et refuse s'il reste un fichier du compte, pour qu'un appel direct par l'API ne saute ni la résiliation ni l'effacement des fichiers ; le compte propriétaire est refusé (route et RPC).

Corrigé le 13/11 : fichiers des sous-dossiers (`interview-files`, `apply-captures` rangent par `<compte>/<id>/…`) et pages de 1 000 ; `apply-captures` effacé ; abonnement déjà terminé ou inconnu de Stripe sans blocage ; toute erreur rend un JSON ; le webhook rend 200 (pas 500 rejoué 3 jours) quand l'événement vise un compte supprimé (23503). Tests : `scraper/tests/test_account_delete_db.py` (deux comptes, paywall allumé), `app/src/lib/__tests__/account-delete.test.mts`.

## Validation

- `npx tsc --noEmit` : vert.
- `npx eslint src` : vert.
- Tests ciblés (38) : verts, dont trois CV collés anonymisés.
- Suite complète : 1 325 tests, 1 318 verts, 7 ignorés faute de base locale configurée, 0 échec.
- `npm run build` : vert.
- Migration rejouée sur Postgres 17 local jusqu'à 208 ; scénario à deux comptes vert : le compte appelant, sa ligne d'abonnement et son Auth disparaissent, l'autre compte et sa ligne restent.
- Revue accessibilité : libellés reliés, état d'erreur annoncé, confirmation destructive explicite, boutons d'annulation et d'action nommés, action impossible désactivée ; contrôles clavier natifs.

## Rendu

Avant : captures QA non suivies du checkout principal, notamment `docs/qa-0811/captures/17-cv-decoupage.jpg`, `15-pipeline.jpg`, `05-abonnement.jpg`, `25-reglages-abonnement.jpg`.

Après : `captures/reglages-1440.png`, `captures/reglages-390.png`, `captures/cv-1440.png`, `captures/cv-390.png` (fixtures locales, Chrome headless). Aucun test ni écriture en production.
