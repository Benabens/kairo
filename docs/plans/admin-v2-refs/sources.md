# Sources — page admin v2 de Kairo (recherche documentaire)

Recherche faite le 11/12/2026 par lecture de contenu primaire (docs officielles, code source GitHub, blogs d'ingénierie du produit lui-même). Aucune capture d'écran dans ce document — c'est une autre étape. Chaque point cite son URL exacte. Quand une source primaire était inaccessible, c'est signalé explicitement plutôt que deviné.

---

## 1. Stripe Dashboard (Home, Customers, Billing analytics)

Source : [docs.stripe.com/dashboard/basics](https://docs.stripe.com/dashboard/basics)

- **Page Home personnalisable** : la page d'accueil (`dashboard.stripe.com/dashboard`) affiche des analyses/graphiques sur l'activité + des notifications importantes (litiges non résolus, vérifications d'identité en attente). On personnalise en cliquant « Ajouter » sous « Vue d'ensemble », on coche/décoche des widgets, puis « Appliquer » ; « Modifier » permet d'en retirer. → transposable : widgets d'accueil pilotables (pas figés), alertes opérationnelles visibles en haut (ex. paiements échoués, tickets ouverts) plutôt que dans un onglet séparé.
- **Fiche client (`/customers`)** : liste filtrable (par e-mail, état de carte, date de création…) ; cliquer sur le nom ouvre une fiche avec abonnements, paiements, moyens de paiement, factures et devis regroupés au même endroit.
- **Raccourcis clavier globaux** : la touche `?` affiche la liste des raccourcis disponibles pour les actions courantes — un raccourci standard et documenté, pas une fonctionnalité cachée.
- **Rubrique « Raccourcis » de la sidebar** : garde les pages épinglées + les pages visitées récemment (toute page visitée s'y ajoute automatiquement et peut être épinglée).
- **Workbench** (fonctionnalité bêta) : logs de toutes les requêtes API réussies/échouées, avec détail de la requête, succès/échec, réponse Stripe et liens vers les ressources associées — modèle pour un journal technique consultable sans aller dans les logs serveur.

Source : [docs.stripe.com/billing/subscriptions/analytics](https://docs.stripe.com/billing/subscriptions/analytics) (Billing Analytics)

- **Définitions exactes et vérifiables** :
  - **MRR** = somme de la valeur mensualisée de tous les abonnements `active` et `past_due` ; exclut taxes, abonnés gratuits, produits mesurés à l'usage. Exemple donné par Stripe : 100 abonnés à 100 $/mois + 50 abonnés à 600 $/an → MRR = (100×100) + (50×600/12) = 12 500 $.
  - **Essais (item-level trials vs `trial_end`)** : pour les essais au niveau d'un item d'abonnement, seuls les items en essai sont exclus du MRR (le reste de l'abonnement contribue) ; pour un essai gratuit classique (`trial_end`), c'est tout l'abonnement qui est exclu pendant l'essai.
  - **Remises/coupons** : réglage explicite — on choisit de soustraire ou non les réductions récurrentes et/ou ponctuelles du MRR ; les remises permanentes récurrentes sont *toujours* soustraites. Changement de réglage : 24–48 h pour se propager.
  - **Remboursements** : un remboursement ponctuel n'affecte le MRR que si le tarif de l'abonnement a changé.
  - **Abonnés actifs** : MRR positif + statut `active`/`past_due` ; si le MRR tombe à 0 (coupon 100 %, annulation), l'abonné est compté « perdu ».
  - **Taux d'attrition (churn)** = abonnés perdus sur 30 jours ÷ (abonnés actifs il y a 30 jours + nouveaux abonnés sur 30 jours) — *les nouveaux abonnés sont au dénominateur*, ce qui distingue Stripe des autres outils (voir §5).
  - **Rétention par cohorte** : cohortes formées au moment où un abonné commence à générer un MRR positif ; la rétention des revenus peut dépasser 100 % (expansion > contraction+churn).
  - **Fonction « Explorer »** : sur certains graphiques (Croissance du MRR, Pertes de revenus liées à l'attrition), on clique pour voir les points de données sous-jacents et les événements qui les composent — très utile pour expliquer un pic/creux sans sortir du dashboard.
  - **Configuration du calcul** (page Billing → « Configurer ») : on choisit *quand* un abonné devient « actif » (au début de l'abonnement vs au premier paiement reçu) — réglage visible, pas une boîte noire.

→ Transposable direct pour Kairo : widget MRR avec définition affichée au survol (abonnement 9 €/mois + 79 €/an, le prix annuel se divise par 12), distinguer churn logo (comptes) vs churn revenu, et un « Explorer » minimal qui montre *quel compte* a généré chaque mouvement de MRR du mois (annulation Stripe → candidat identifié).

---

## 2. Linear (densité, vues, Triage)

Source : [linear.app/docs](https://linear.app/docs) (structure de la doc)

- La doc est organisée en sections fonctionnelles (Intake/Triage, Planning, Issues and cycles, Insights and outcomes, Working in Linear…) plutôt que par mécanisme d'interaction — signe que Linear documente des *flux de travail*, pas des widgets isolés.

Source : [linear.app/docs/triage](https://linear.app/docs/triage)

- **Triage = boîte de réception avant le vrai flux** : les tickets créés via intégrations (Slack, Sentry) ou par des personnes hors de l'équipe arrivent ici, pas directement dans le board — on les « review, update, and prioritize » avant qu'ils rejoignent le workflow.
- **Affichage** : Triage apparaît comme une entrée dédiée sous l'équipe dans la sidebar, activable dans Team Settings → Automations → Triage.
- **Actions avec raccourcis à une touche** sur un ticket ouvert : **Accepter** (`1`), **Rejeter** (`2`, passe en Canceled avec commentaire optionnel), **Marquer comme doublon** (`3` ou `MM`, fusion avec un ticket existant), **Reporter** (`H`, masqué jusqu'à une date ou une nouvelle activité).
- **Automatisations avancées** (Business/Enterprise) : attribution automatique, règles de routage, « Triage Intelligence » (IA qui suggère assignataire/labels).

→ Transposable : une file « Triage » pour l'admin Kairo (ex. signalements, tickets support entrants, remboursements demandés) avec 3-4 actions à raccourci clavier à une touche plutôt que des menus.

- **Raccourcis clavier globaux / Cmd+K** : **non vérifié** — la page `linear.app/docs/keyboard-shortcuts` a renvoyé une 404 au moment de la recherche (changement d'URL probable côté Linear) ; idem pour une page dédiée au command menu. Le principe du « Cmd+K partout » est de notoriété publique mais je n'ai pas pu citer de page officielle à jour.

---

## 3. Vercel (Overview, Observability)

Source : [vercel.com/docs/observability](https://vercel.com/docs/observability)

- **Observability disponible sur tous les plans** (gratuit inclus), avec des fonctionnalités et une rétention plus longues sur Observability Plus (Pro/Enterprise).
- **Workflow documenté en 6 étapes** : choisir la fonctionnalité à investiguer (ex. Vercel Functions) → choisir la période → zoomer sur un graphique (ex. Error Rate) en cliquant-glissant puis « Zoom In » → réordonner la liste des routes par taux d'erreur ou durée → cliquer une route pour le détail → lien direct vers les logs de cette fonction depuis sa vue.
- **Table des sources de données disponibles**, avec distinction claire niveau équipe vs niveau projet : Vercel Functions, External APIs, CDN Requests, Middleware, Fast Data Transfer, Image Optimization, ISR, Blob, Build Diagnostics (projet seulement), AI Gateway, Queues, External Rewrites, Microfrontends, AI Traffic, MCP (projet seulement).
- **6 types d'événements trackés** : CDN Requests, Vercel Function Invocations, External API Requests, Routing Middleware Invocations, AI Gateway Requests, Custom Metrics — une seule requête HTTP peut générer plusieurs de ces événements (exemple donné : 1 CDN + 1 Middleware + 1 Function + 2 External API + 1 AI Gateway = 6 événements pour une requête).
- **CLI-first** : toutes les actions ont un équivalent `vercel` CLI documenté (`vercel logs requests --query 'httpStatus:500' --json`, `vercel curl --trace --json`, `vercel metrics schema`) — permet de scripter des vérifications plutôt que cliquer dans le dashboard.
- **Notebooks** : requêtes Observability sauvegardables/organisables, réutilisables (pas juste des vues éphémères).

→ Transposable : une seule page « Observabilité » pour Kairo qui croise logs (Railway/Vercel), état des crons (`kairo-scan`, `kairo-digest`…) et coût LLM (`kairo-llm-worker`, plafond 50 $/mois) avec le même principe de zoom temporel + liste triable par erreur/durée plutôt que des tableaux figés par service.

---

## 4. PostHog (activation, rétention, cohortes)

Source : [posthog.com/docs/product-analytics/retention](https://posthog.com/docs/product-analytics/retention)

- Définition : la rétention « shows you how many users return during subsequent periods » — repose sur un **événement de départ** (qui entre dans la cohorte) et un **événement de retour** (qui compte comme retenu).
- « Users cannot exist in more than one cohort » mais « can appear in more than one retention period. »
- **Matrice de rétention** : colonne cohorte (plage de dates) + taille de cohorte + « Week 0 » toujours à 100 % + colonnes suivantes en % relatif à Week 0.
- Deux modes de calcul : « On » (seulement les utilisateurs revenus *exactement* sur l'intervalle) vs un mode cumulatif/progressif.

Sources : [posthog.com/docs/new-to-posthog/getting-hogpilled](https://posthog.com/docs/new-to-posthog/getting-hogpilled), [posthog.com/docs/new-to-posthog/activation](https://posthog.com/docs/new-to-posthog/activation), [posthog.com/product-engineers/activation-metrics](https://posthog.com/product-engineers/activation-metrics)

- **North Star metric** : un seul chiffre, précurseur du revenu (pas le revenu lui-même) — exemples cités : Facebook = utilisateurs actifs quotidiens, Airbnb = nuits réservées, Uber = nombre de trajets. Pour un produit tout jeune, « signups » est un North Star acceptable en attendant mieux.
- **Activation = seuil au-delà duquel un utilisateur revient probablement.** Exemples concrets cités par PostHog : Dropbox = 1 fichier stocké dans la 1ère semaine ; Uber = 1er trajet pris ; Pinterest = usage > 4 jours sur le mois (pas un événement unique mais une fréquence) ; PostHog lui-même (session replay) = avoir regardé ≥ 5 replays.
- **Méthode pour trouver sa métrique d'activation** (article « How we found our activation metric ») : lister des groupes de 3-5 événements candidats, écrire une requête de corrélation avec la rétention à 3 mois, et garder le groupe dont le taux de rétention dépasse nettement la moyenne — ex. chez PostHog : « watched ≥5 replays AND set a replay filter at least once ».
- Avertissement : une définition d'activation trop stricte (1 % des utilisateurs l'atteignent mais 100 % d'entre eux retiennent) est **inutile** — il faut un seuil qui active un nombre significatif d'utilisateurs ET qui prédit vraiment la rétention.

→ Transposable : Kairo a déjà un candidat naturel de North Star (candidature réellement envoyée, pas juste une offre ajoutée) ; définir l'activation comme un petit groupe d'événements vérifié par corrélation avec la rétention à 30 jours, pas par intuition.

---

## 5. Baremetrics, ChartMogul, ProfitWell — définitions de métriques

### ChartMogul (lu directement sur help.chartmogul.com — contenu primaire)

- **MRR** ([help.chartmogul.com/article/154](https://help.chartmogul.com/article/154-chart-monthly-recurring-revenue-mrr)) : `MRR = (Montant payé − remises − taxe) ÷ nombre de mois de l'intervalle de facturation`. Exemple : plan annuel 1 200 $ avec remise de 200 $ → MRR = (1 200−200)/12 = 83,33 $. Les frais de setup (one-time) n'y entrent jamais.
  - **Paiements au prorata** : ChartMogul remet à l'échelle le montant prorata sur l'intervalle complet pour calculer le MRR — avec deux comportements selon que la facture couvre le nouveau prix complet (remplace l'ancien MRR) ou seulement la différence (s'ajoute).
  - **Factures ouvertes/payées/remboursées** : le MRR démarre par défaut seulement quand la 1ère facture est intégralement payée (réglable) ; un remboursement intégral peut retirer le MRR de l'historique si le réglage est activé ; **les remboursements partiels n'affectent jamais le MRR**.
- **Net MRR Retention (NRR)** ([article 143](https://help.chartmogul.com/article/143-chart-net-mrr-retention)) : `(MRR départ + Expansion + Réactivation − Contraction − Churn) ÷ MRR départ`. Exemple ChartMogul : 100 $ de départ, +10 $ expansion, −10 $ churn, −10 $ contraction → NRR = 90 %.
- **Glossaire** ([article 166](https://help.chartmogul.com/article/166-subscription-analytics-glossary)) : ARR = MRR × 12 ; LTV = « total estimated gross margin […] over their lifetime » ; Expansion/Contraction/Churn/Reactivation définis comme des *mouvements* classés automatiquement (pas des états).
- **Mouvements de MRR** ([article 163](https://help.chartmogul.com/article/163-understanding-mrr-movements)) : 6 catégories exhaustives — New Business, Expansion, Contraction, Churn, Reactivation, Neutral — chaque changement de MRR appartient à exactement une catégorie, loggée comme un événement daté.
- **Fiche client** ([article 104](https://help.chartmogul.com/article/104-customers-and-customer-profiles)) : en-tête avec avatar (Clearbit → Gravatar → initiale stylisée en repli), MRR courant, ARR, Net payments (total payé − remboursements), « Paid subscriber since » / « Paid subscriber for » avec survol pour voir les dates exactes.

### Baremetrics — accès direct impossible, lu via sources secondaires citant le texte exact

**Signalé explicitement** : `baremetrics.com/academy/*` a renvoyé 404 (WebFetch) puis `SOURCE_NOT_AVAILABLE` (Exa) aux deux tentatives — impossible de lire la page primaire directement au moment de la recherche. Les définitions ci-dessous sont reprises de sources qui citent le texte exact de Baremetrics avec référence (gistjunction.com, onemanonly.com, digitalvantage.ch — eux-mêmes vérifiés le 13/10/2026 contre Baremetrics Help Center) :
- MRR = normalisé au mois ; formule simple citée : « MRR = number of customers × average billed amount ». Annuel : `/12` (ex. 1 200 $/an → 100 $/mois). Hebdomadaire : `×4.33`. Essais et frais ponctuels exclus. Remise/coupon toujours déduite (ex. 50 % de coupon sur un plan à 10 $ → MRR = 5 $) ; un coupon à 100 % classe le client en utilisateur gratuit (hors MRR).
- Retard de paiement : Baremetrics considère un client « churné » après **30 jours** d'impayé, avec auto-annulation **31 jours** après la première facture échouée.
- Abonnement en pause : compté comme churn, puis comme réactivation à la reprise des paiements.
- Formule de churn client (logo) citée : `(clients perdus sur la période / clients au début de la période) × 100` — **dénominateur différent de Stripe**, qui ajoute les nouveaux clients au dénominateur (Stripe = plus favorable en période de croissance).
- Les plans annuels ont une fenêtre de churn à 365 jours et n'apparaissent pas dans les graphiques de churn avant un an d'existence.

→ Transposable : pour Kairo (9 €/mois ou 79 €/an), toujours normaliser l'annuel ÷12 dans le widget MRR interne, et choisir *explicitement* une formule de churn (logo ou revenu) plutôt que de la laisser implicite dans le code.

---

## 6. Supabase Studio, Retool, Forest Admin

### Supabase Studio (lu directement sur supabase.com/docs — primaire)

- **Logs** ([supabase.com/docs/guides/observability/logs](https://supabase.com/docs/guides/observability/logs)) : filtre par type (API Gateway, Postgres, Auth, Storage, PostgREST, Edge Function, Realtime, pooler), par niveau (success/warning/error), par statut HTTP/SQLSTATE, par méthode, par chemin, par utilisateur (match sur l'ID Auth ou le sujet du JWT). Mode « Live » (auto-refresh), export CSV/JSON (jusqu'à 1000 lignes), URL partageable qui encode les filtres courants. Rétention selon le plan : 1 jour (Free) → 7 (Pro) → 28 (Team) → 90 (Enterprise).
- **Reports** ([supabase.com/docs/guides/observability/reports](https://supabase.com/docs/guides/observability/reports)) : dashboards dédiés par service (API Gateway, Auth, Database, Storage) avec des graphiques nommés et leur « Key Insight » explicite — ex. pour Auth : Active Users, Sign In Attempts by Type, Sign Ups, API Gateway Auth Errors, Password Reset Requests. **Reports personnalisables** avec blocs SQL inline depuis avril 2025 (blog « Keeping Tabs on What's New in Supabase Studio »).
- **Table Editor** : tabs façon VS Code (mode preview en italique tant qu'on n'édite pas), SQL Editor inline accessible depuis n'importe où dans le dashboard.

### Retool (lu sur docs.retool.com et retool.com/blog — primaire)

- **Page produit « Admin panels »** ([retool.com/use-cases/admin-panels](https://retool.com/use-cases/admin-panels)) : argumentaire exact — « Engineering governs, everyone else can execute » (permissions granulaires, audit logs, SSO) ; CRUD complet avec écritures *contrôlées par requête* (l'ingénierie définit ce qui est permis, pas l'utilisateur final).
- **Tutoriel « Super Subscription Center »** ([retool.com/blog/how-to-build-a-super-subscription-center-in-retool-using-stripe-and-sync-inc](https://retool.com/blog/how-to-build-a-super-subscription-center-in-retool-using-stripe-and-sync-inc)) : panneau client+abonnement en lecture (texte Markdown dynamique lié à la ligne sélectionnée) + actions à côté (voir facture = ouvrir l'URL hébergée Stripe ; annuler l'abonnement = requête DELETE). Pour toute action destructrice : **« Show a confirmation modal before running »** cochée dans les réglages avancés de la requête, bouton coloré en rouge, et un délai de 1000 ms avant de re-déclencher la requête de lecture pour laisser le temps à la propagation.
- **Permissions** ([docs.retool.com/org-users/quickstart](https://docs.retool.com/org-users/quickstart)) : Users / Groups (bundlent l'accès aux apps/ressources) / Roles (accès aux réglages de l'org elle-même) / User attributes (propriétés custom type région/département pour personnaliser le comportement d'une app).

### Forest Admin (lu sur docs.forest.app — primaire)

- **Smart Actions** = le mécanisme générique pour toute action métier non-CRUD : scope `Single`/`Bulk`/`Global`, formulaire dynamique, et un `ResultBuilder` qui peut renvoyer succès/erreur/webhook/fichier/redirection/en-tête custom.
- **Exemple officiel « Impersonate a user »** ([docs.forest.app/legacy/javascript-agents/.../impersonate-a-user](https://docs.forest.app/legacy/javascript-agents/reference-guide/actions/smart-action-examples/impersonate-a-user.md)) : l'action renvoie un objet `webhook` (URL de login + méthode + headers + body avec un `adminToken`) que le navigateur de l'admin exécute directement, pour que les cookies de session soient posés côté navigateur comme un login normal — pas un transfert de token côté serveur.
- Les actions avancées (code-based) donnent accès à `context.caller` (qui déclenche l'action) et `context.getRecordIds()` — donc toute Smart Action connaît nativement *qui* l'a lancée, utile pour un journal d'audit.

→ Transposable : pour Kairo, un « Smart Action »-like générique (formulaire + confirmation + webhook/redirection) au lieu de coder une page dédiée par action admin (rembourser, offrir un mois, résilier).

---

## 7. Admins open source réels — lecture du code GitHub

### Cal.com (`calcom/cal.com`)

- Pages admin sous **`apps/web` → `/settings/admin`, `/settings/admin/users`, `/settings/admin/users/[id]/edit`, `/settings/admin/impersonation`, `/settings/admin/organizations`, `/settings/admin/oAuth`, `/settings/admin/flags`** (migration app router : [PR #12561](https://github.com/calcom/cal.com/pull/12561)).
- **Impersonation** : provider dédié `ImpersonationProvider` importé depuis `@calcom/features/ee/impersonation/lib/ImpersonationProvider` dans [`packages/features/auth/lib/next-auth-options.ts`](https://github.com/calcom/cal.com/blob/f7b2f276/packages/features/auth/lib/next-auth-options.ts) ; la session porte un champ `impersonatedBy` propagé jusqu'au JWT. [PR #13066 "impersonation improvements"](https://github.com/calcom/cal.com/pull/13066) ajoute un **retour à l'admin** (« return to user ») testé pour 3 scénarios : admin→user puis retour, propriétaire d'org→membre puis retour, propriétaire d'équipe→membre (déconnexion forcée, pas de retour).
- **Lockdown (comptes admin verrouillés)** : dans `authorizeCredentials`, un rôle `ADMIN` dont le mot de passe est invalide ou le 2FA non activé devient `INACTIVE_ADMIN` à la connexion, avec une raison précise (`"both" | "password" | "2fa"`) renvoyée au front — l'admin ne se connecte pas tant que le MFA n'est pas en ordre (sauf en dev/E2E).
- **License Open Core** : Admin Panel + Impersonation sont listés explicitement comme fonctionnalités **Enterprise Edition** (`/ee`) dans le README du repo, pas dans le cœur AGPLv3.

### Dub (`dubinc/dub`)

- Admin séparé sous le chemin **`apps/web/app/(ee)/admin.dub.co/(dashboard)/`** avec des pages dédiées : `page.tsx` (impersonation + liens rapides), `revenue/page.tsx`, `commissions/page.tsx`, `partners/fraud/page.tsx`, `domains/page.tsx`, `programs/page.tsx`.
- **Garde d'accès `withAdmin`** ([commentaire de review sur PR #4022](https://github.com/dubinc/dub/pull/4022)) : vérifie d'abord la session (401 si absente), puis `getDubAdminRole(session.user.id)` (401 si pas admin) — *avant* que le handler ne s'exécute. Le flag `isAdminImpersonation: true` posé sur un `VerificationToken` ne peut être créé que depuis l'intérieur de cette route protégée.
- **Impersonation = génération d'un lien de login**, pas un transfert de session direct : `apps/web/app/(ee)/api/admin/impersonate/route.ts` cherche l'utilisateur par e-mail *ou* par e-mail de partenaire *ou* par slug de workspace (rôle `owner` uniquement), puis mint un verification token à usage unique qui bypasse le SAML obligatoire lors de ce login précis (`apps/web/lib/auth/admin-impersonation.ts`, un `Set` en mémoire qui marque/consomme l'e-mail).
- **Ban utilisateur** : `apps/web/lib/admin/ban-user.ts` délègue à une fonction `banUser` qui orchestre plusieurs effets (config e-mail, planification de suppression, transfert des liens du workspace possédé, opérations d'abonnement et de fraude, nettoyage des images stockées) — un seul point d'entrée pour une action qui touche plusieurs tables.
- **UI minimaliste** : la page admin d'accueil est littéralement un formulaire centré max-width `screen-sm`, sections empilées séparées par un simple `divide-y` — pas de dashboard chargé, juste des actions one-shot (impersonate, ban, disable/restore workspace).

### Plausible (`plausible/analytics`, Elixir/Phoenix LiveView)

- Interface « Customer Support » (`/cs`) **réservée à l'Enterprise Edition** (`on_ee do … end` dans [`lib/plausible_web/router.ex`](https://github.com/plausible/analytics/blob/master/lib/plausible_web/router.ex)), protégée par un pipeline dédié (`PlausibleWeb.AuthPlug` + `PlausibleWeb.SuperAdminOnlyPlug`).
- Routes dédiées par type de ressource plutôt qu'une page générique : `live "/cs/teams/team/:id"`, `live "/cs/users/user/:id"`, `live "/cs/sites/site/:id"` — remplace l'ancien back-office générique Kaffy ([PR #5390 "Customer support"](https://github.com/plausible/analytics/pull/5390)).
- **Refonte en composants par onglet** ([PR #5611](https://github.com/plausible/analytics/pull/5611)) : chaque ressource CRM a sa propre LiveView avec des composants extraits par onglet — code organisé par ce qu'un support voit, pas par type de donnée technique.
- **Fonctionnalités visibles sur la fiche d'une équipe** : vues consolidées (ajoutées ensuite, [commit 6825d14](https://github.com/plausible/analytics/commit/6825d1468648a8c5f536211b0aa89ad8140f6a77)), usage affiché directement au-dessus du formulaire utilisateur plutôt qu'en page séparée, lien direct vers Paddle ([PR #4229](https://github.com/plausible/analytics/pull/4229)) — montre une évolution vers *moins de clics* pour l'info la plus demandée (usage).

### Documenso (`documenso/documenso`)

- Backend : un **routeur tRPC unique `adminRouter`** composé de sous-routeurs scoppés (`organisation`, `organisationMember`, `claims`, `stripe`, `license`, `user`, `document`, `recipient`, `emailDomain`/`emailTransport`, `team`/`teamMember`) — chaque fichier = une seule responsabilité (`packages/trpc/server/admin-router/*.ts`).
- Frontend Remix sous **`apps/remix/app/routes/_authenticated+/admin+/`** : `organisations.$id.tsx`, `users.$id.tsx` (edit), `organisation-stats._index.tsx`.
- **Gestion utilisateur** : `enableUserRoute`/`disableUserRoute` (suspension/restauration d'accès), `resetTwoFactorRoute` (reset 2FA pour un utilisateur bloqué — cas support classique), `findUserTeamsRoute` (audit des équipes d'un utilisateur).
- **Stats org** ([PR #2904](https://github.com/documenso/documenso/pull/2904)) : page avec filtres debounced synchronisés dans l'URL (recherche, claim, période), table triable avec 3 modes d'affichage (usage / quotas / moyennes) — les moyennes sont corrigées par le nombre de jours écoulés dans le mois en cours.
- **Admin dashboard stats** ([PR #1080](https://github.com/documenso/documenso/pull/1080)) : graphiques de croissance mensuelle des utilisateurs actifs (`UserWithDocumentChart`, `recharts`) + MAU cumulatif/non-cumulatif sur l'année ([PR #1724](https://github.com/documenso/documenso/pull/1724)).
- Première version historique ([PR #396](https://github.com/documenso/documenso/pull/396)) : 4 blocs seulement — stats d'instance, gestion des utilisateurs, édition d'un utilisateur, liste des abonnements. Preuve qu'un admin minimal viable = 4 écrans.

### Bonus — Twenty CRM (`twentyhq/twenty`), le plus complet sur l'impersonation

- **Impersonation = mutation GraphQL `impersonate(userId, workspaceId)`** qui renvoie un `loginToken` à usage unique consommé côté front par `startImpersonating(token)` ([`useHandleImpersonate.ts`](https://github.com/twentyhq/twenty/blob/7b5d313d/packages/twenty-front/src/modules/settings/admin-panel/hooks/useHandleImpersonate.ts)) — garde-fou explicite dans le hook : on ne peut pas s'impersonifier soi-même.
- **Panneau admin serveur** ([PR #21321](https://github.com/twentyhq/twenty/pull/21321)) : une carte « Administrator access » par utilisateur avec deux interrupteurs indépendants (*Full admin panel access* et *Impersonation*) — chaque bascule déclenche une **confirmation avec code 2FA frais** (pas juste un mot de passe en cache), le dernier admin complet ne peut pas se retirer son propre accès (verrou transactionnel avec lock de ligne), et un `NoImpersonationGuard` empêche qu'une session déjà impersonifiée ne s'auto-élève en admin complet.
- **Historique** : la fonctionnalité d'impersonation existait dès 2023 ([PR #976](https://github.com/twentyhq/twenty/pull/976)) avec une subtilité produit : l'utilisateur impersonifié peut lui-même **autoriser ou interdire** d'être impersonifié (`allowImpersonation`) — modèle different de Cal.com/Dub où seul l'admin décide.

### Autres bonus (rapide)

- **Papermark** ([`pages/settings/people.tsx`](https://github.com/papermark/papermark/blob/1e269441/pages/settings/people.tsx)) : pas d'admin plateforme trouvé, mais une gestion d'équipe par rôle (ADMIN/MANAGER/MEMBER/DATAROOM_MEMBER) avec description textuelle de chaque rôle affichée directement dans le menu de sélection — évite qu'on choisisse un rôle sans en comprendre la portée.
- **Umami** : pas d'impersonation ni de panneau « admin plateforme » central trouvé dans le code public — un admin voit tous les sites via le profil de chaque utilisateur plutôt que par une vue globale (confirmé par un mainteneur sur [issue #1987](https://github.com/umami-software/umami/issues/1987)).
- **Formbricks** : panneau de réglages unifié (workspace/organisation/compte) avec une sidebar partagée plutôt que des admin séparés ([PR #7904](https://github.com/formbricks/formbricks/pull/7904)) — pas de panneau super-admin plateforme distinct trouvé rapidement.

---

## 8. Impersonation / « voir comme l'utilisateur » — bonnes pratiques

### Source primaire la plus solide : blog d'ingénierie Pigment

[engineering.pigment.com/2026/04/08/safe-user-impersonation](https://engineering.pigment.com/2026/04/08/safe-user-impersonation/) — 4 principes explicitement posés *avant* d'écrire du code :
1. **Lecture seule par défaut** : « If the impersonation feature can't guarantee this, it shouldn't exist. »
2. **Sessions bornées dans le temps** (30 minutes chez Pigment), expiration automatique — limite la surface d'une session oubliée ou compromise.
3. **Journal d'audit complet** : qui a impersonifié qui, quand, dans quelle organisation — visible par l'organisation impersonifiée elle-même (exigence SOC 2 / RGPD).
4. **Portée = intersection, jamais union** des accès de l'impersonateur et de l'impersonifié.

Détails d'implémentation cités : un **nouveau JWT** est émis (pas un simple flag sur la session existante) avec l'identité de l'utilisateur cible, l'identité de l'admin dans une claim séparée (traverse tous les services), un flag lecture-seule *dans le token lui-même* (pas inféré côté front), et une expiration. Le flag lecture-seule est vérifié par un middleware d'auth sur chaque requête ; un **analyseur statique au build** (Roslyn analyzer côté .NET) force chaque nouvel endpoint à être explicitement tagué autorisé/interdit en session lecture-seule — sans quoi le build échoue. Widget persistant dans la sidebar + bordure sombre sur tout l'écran pendant l'impersonation.

### Confirmé par le code des produits eux-mêmes (section 7)

- **Dub** : double vérification serveur (session + rôle admin) avant même d'atteindre le handler ; le token d'impersonation à usage unique ne peut être créé que depuis cette route protégée — pas de chemin pour qu'un utilisateur normal en obtienne un.
- **Cal.com** : `impersonatedBy` dans la session (traçabilité), bouton de retour à l'identité admin, et un cas documenté où l'impersonation déconnecte complètement si le contexte ne le permet pas (propriétaire d'équipe → membre).
- **Twenty** : confirmation avec 2FA frais pour *accorder* le droit d'impersonifier, garde explicite contre l'auto-élévation pendant une session déjà impersonifiée, et un modèle où la cible peut elle-même interdire d'être impersonifiée.
- **Forest Admin** : l'impersonation se fait via un webhook de login exécuté côté navigateur (pas un transfert de token serveur-à-serveur) — les cookies de session sont posés normalement, ce qui simplifie l'intégration mais déplace la responsabilité de sécurité sur le canal HTTPS + l'`adminToken`.

### Retool (officiel, retool.com/blog)

- Toute action destructrice (ex. annuler un abonnement) : case **« Show a confirmation modal before running »** cochée systématiquement + bouton coloré rouge + délai avant de re-rafraîchir les données pour refléter l'état réel.

→ Note méthodologique : plusieurs autres pages trouvées sur l'impersonation (bastionary.com, oleg.is, syntaqx.com, swarmz.net) ressemblent à du contenu généré/SEO plutôt qu'à des sources d'ingénierie primaires d'une entreprise connue — elles ne sont **pas** citées comme preuve ci-dessus, seulement Pigment (blog d'ingénierie identifié, auteur nommé, post daté) et le code réel des produits de la section 7.

---

## 9. Ce qu'un fondateur solo regarde chaque matin

### Pieter Levels (Nomad List, Remote OK, Photo AI)

- **« Situation monitor »** : un dashboard perso qui mélange *volontairement* des métriques business et personnelles — revenu + gains d'investissement + marge + **score de sommeil** + dernière séance de sport, décrit dans son propre post ([levels.io/passed-10m-revenue-investment-gains](https://levels.io/passed-10m-revenue-investment-gains), 23/09/2026) : « I keep my revenue/gains together with my profit margin and my sleep score in my situation monitor dashboard, as those are equally important. »
- **Health checks avant tout dashboard business** (transcript [Lex Fridman Podcast #440](https://lexfridman.com/pieter-levels-transcript/)) : une page `healthcheck.php` avec des émojis vert/rouge par vérification (vitesse internet d'une ville, inscriptions des dernières 24h — « did people sign up? because maybe signup broke »), surveillée par UptimeRobot qui cherche le caractère ❌ et alerte sur Telegram en moins d'une minute. Citation : « It feels good to look at. »
- **`/open` public** (Nomad List, Remote OK, Photo AI) : revenu, CO2 retiré de l'atmosphère, P&L complet, marge (73-94,5 % selon les années), nombre de « bots » (process serveur), et une valorisation estimée par un multiple PE — décrit dans l'interview [My First Million](https://levels.io/my-first-million) (14/07/2022) par Pieter Levels lui-même + Sam Parr/Shaan Puri qui commentent la page en direct.

### Marc Lou (ShipFast, DataFast)

- **Tracker de revenu physique** ([marclou.com/tweets/i-built-a-revenue-tracker-for-my-1m-journey](https://marclou.com/tweets/i-built-a-revenue-tracker-for-my-1m-journey), 07/08/2024) : une API perso qui agrège les paiements de 10+ comptes Stripe, poussée toutes les heures sur un écran LaMetric physique posé dans son bureau — motivation visuelle constante, pas un dashboard qu'on ouvre.
- **Raison de création de DataFast** (newsletter [marcfa.st/newsletters](https://marcfa.st/newsletters)) : avant DataFast, il ouvrait **deux dashboards séparés chaque jour** (Plausible pour le trafic, Stripe pour le revenu) et la question qui n'avait de réponse nulle part était « quel visiteur a fait du revenu ? » — la métrique qui manquait est devenue le produit. Citation : « I didn't want to know that I had 3,000 visitors. I wanted to know that Google brought $2,400. »

### Tony Dinh (TypingMind, Black Magic, DevUtils, Xnapper)

- **Interview Indie Hackers** ([indiehackers.com/post/tony-dinh-on-how-he-runs-3-profitable-projects-simultaneously](https://www.indiehackers.com/post/tony-dinh-on-how-he-runs-3-profitable-projects-simultaneously-879035fb2e)) : donne un **tableau MRR par produit** (pas un total agrégé opaque) et nomme explicitement le pire problème opérationnel d'un solo multi-produits : « Mixed revenue reports, shared accounts, email support, partnerships, multiple payment accounts — it took me quite a while to find a workflow to consolidate all this. »
- **Newsletter mensuelle avec chiffre MRR exact en titre** ([news.tonydinh.com](https://news.tonydinh.com/p/may-2022-7-839-mrr-travel-experiments-and-a-new-app-1165569)) : discipline de reporting public régulier (ex. « $7,839 MRR ») avec la cause précise de chaque saut (ex. « onboarded a new Business customer, MRR += $624.88 »).

### Baremetrics — Open Startups (fondateur Josh Pigford)

- **Origine du mouvement** ([buffer.com/resources/transparency-movement](https://buffer.com/resources/transparency-movement/)) : Baremetrics a rendu son propre dashboard public en février 2014 — à l'origine « par paresse » (pour servir de démo produit sans fausses données), pas par conviction a priori.
- **AMA Indie Hackers de Josh Pigford** ([indiehackers.com/post/i-m-josh-pigford-founder-of-baremetrics-ama](https://www.indiehackers.com/post/i-m-josh-pigford-founder-of-baremetrics-ama-Ed7vxKpysHmNE8gT42En)) : distingue **transparence interne** (toute l'équipe voit toutes les métriques sauf les salaires) de **transparence externe** — et pose la règle « if you can't figure out how to tell a story with the data, it probably isn't worth it » publier.
- **Podcast Startups For The Rest Of Us** ([episode 244](https://www.startupsfortherestofus.com/episodes/episode-244-competition-transparency-and-funding-with-baremetrics-founder-josh-pigford)) : Pigford nuance son propre mouvement a posteriori — la transparence pour la transparence a « perdu de son charme », ce qui compte c'est raconter une histoire avec les chiffres, pas juste les publier par vanité.

---

## Synthèse rapide : ce qui est le plus directement réutilisable pour Kairo

1. **MRR + définition au survol** (Stripe/ChartMogul) avec annuel ÷12 et distinction churn logo/revenu.
2. **File « Triage »** à raccourcis une-touche (Linear) pour les tickets/signalements entrants.
3. **Observabilité unique** croisant logs + état des crons Railway + coût IA (Vercel Observability, adapté).
4. **North Star + métrique d'activation testée par corrélation** (PostHog) plutôt que choisie à l'intuition.
5. **Impersonation lecture-seule, bornée, journalisée, bannière visible** (Pigment + Dub + Cal.com + Twenty) — le modèle le plus complet et le mieux sourcé des 9 points.
6. **Fiche compte dense façon Forest Admin/ChartMogul** : identité + MRR/ARR + historique + actions à un clic avec confirmation obligatoire sur toute action destructrice (Retool).
7. **Health check minute-par-minute avant tout dashboard business** (Pieter Levels) — pertinent pour Kairo vu les crons et le worker LLM à plafond de dépense.

Skills consultées pour ce chantier : aucune skill de design/code appliquée (tâche de recherche documentaire pure, sans code ni UI) ; `mp-research` envisagée mais écartée pour éviter une re-délégation inutile vu que les outils de recherche (WebSearch/WebFetch/Exa) étaient déjà explicitement fournis dans la consigne.
