# Administration du propriétaire (`/admin`)

Chantier `admin-backoffice` (05-06/12/2026). Une page de l'app réservée au compte du propriétaire : qui est
inscrit, qui paie, ce que coûte l'IA de chacun face à ce qu'il rapporte, les travaux d'IA en panne, et
quelques gestes sur un compte. Glossaire : `CONTEXT.md` § Exploitation. Décision de la vue lecture seule :
`docs/adr/0006-vue-lecture-seule-par-la-base.md`. Modèle de données : en-tête de
`supabase/migrations/241_admin_backoffice.sql`.

## Ce que couvre /admin

Admin v3 (14/12/2026) : une barre latérale repliable, sept sections et une palette (« Navigation » plus bas) :

- **Vue d'ensemble** (`/admin`) : une phrase qui dit ce qui va mal, la liste « À traiter » (paiement
  refusé, travaux d'IA en échec ou bloqués, sentinelle, dépense d'IA, mois offerts qui finissent), la ligne
  **Support** (une seule sortie : « Ouvrir Support »), puis les chiffres sur 30 jours.
- **Comptes** (`/admin/comptes`) : le registre (recherche, filtres, tri) et la fiche d'un compte (`?compte=`) :
  abonnement, coût d'IA, fil des événements, gestes (offrir des mois, voir comme, suspendre, supprimer) et
  **support** : « Écrire » (`mailto:`) et « Voir ses messages » (recherche Gmail de l'adresse, nouvel onglet).
- **Argent** (`/admin/argent`) : revenu mensuel et sa courbe, ce qui a changé, à surveiller (paiements refusés,
  renouvellements, offerts), d'où viennent les abonnés, puis le **parcours des inscrits** (`kairo_funnel()`, 237,
  déjà dans `admin_overview().funnel`) : six étapes en mots, barres sobres en part des inscrits, tableau semaine
  par semaine. Pas de chiffre d'« activation » en tête : l'activation n'est qu'une étape du parcours.
- **Coût IA** (`/admin/ia`) : dépense du mois et projection, par usage, les plus coûteux face à leur revenu, les
  comptes au plafond, les échecs par cause, les travaux à reprendre.
- **Santé** (`/admin/sante`) : tâches du jour (six crons), interrupteurs, file des travaux, marge de la base,
  erreurs (lien Sentry).
- **Support** (`/admin/support`) : messages (lien Gmail filtré sur le sujet réel du formulaire, `SUPPORT_SUBJECT`
  de `lib/support.ts`), trouver un compte, suppressions, comptes suspendus, gestes récents.
- **Journal** (`/admin/journal`) : les gestes d'admin, par jour et par famille.
- **Actions rapides** (⌘K, partout dans `/admin`) : chercher un compte, ouvrir sa fiche, lui écrire, voir ses
  messages, offrir un mois, voir comme, suspendre, rejouer les échecs, aller à une section, voir les raccourcis. Toute écriture passe
  par un aperçu puis une confirmation, et va au journal ; « Écrire à » et « Voir les messages de » n'écrivent
  rien (un brouillon d'e-mail, une recherche Gmail).

L'app ne lit jamais Gmail : pas de table de messages, pas de jeton Sentry. Au téléphone (≤ 640 px), les tables
deviennent des lignes empilées (`styles/admin-finition.css › .adm-stack`) : aucune page ne défile de côté.

## Qui y entre

Le propriétaire seul (`kairo_is_owner()`, identifiant constant de la 030 ; jamais une adresse). Trois
verrous, chacun suffisant :

1. **Serveur de l'app** : `app/src/app/admin/layout.tsx` appelle `adminSupabase()` (`lib/admin/server.ts`),
   qui répond 404 à tout autre compte, connecté ou non. Chaque action serveur revérifie
   (`ownerClient()`), l'identifiant du compte visé est validé (UUID).
2. **Base** : chaque RPC `admin_*` commence par `kairo_private.admin_guard()` (refus 42501 hors
   propriétaire, et pour un jeton MCP du propriétaire : seule la session de l'app administre). Même
   appelée à la main avec un jeton d'abonné, elle ne rend rien.
3. **Tables** : `admin_audit_log`, `account_block`, `mcp_usage_daily` ont la RLS active sans politique et
   aucun droit pour `anon` / `authenticated` (ni pour `service_role` sur le journal) : la Data API ne les
   ouvre à personne. Le journal refuse UPDATE et DELETE (déclencheur) ; TRUNCATE reste au seul rôle
   propriétaire de la table (restauration de la sauvegarde). Ses détails sont des valeurs connues, jamais
   du texte libre (`admin_audit_record` refuse le reste).

Vercel n'a jamais la service-role : les RPC gardées sont la seule porte.

## Navigation (admin v3, 14/12/2026)

Une barre latérale, jumelle de celle de l'app (direction A du labo, `docs/plans/admin-v3-recherche.md`). Le modèle
est unique et pur : `lib/admin/nav.ts` (`ADMIN_NAV`, sept entrées ; `ADMIN_HREF` ; `activeSection` ; `navBadges` ;
`goChord` ; `shortcutList` ; `refreshDue`), testé par `admin-nav.test.mts`. La barre (`components/admin/admin-sidebar.tsx`,
`styles/admin-shell.css`), la palette et le téléphone le lisent tous : une section ajoutée là apparaît partout.

- **Sept entrées, deux filets** : Vue d'ensemble · Comptes, Argent, IA · Santé, Support, Journal. Santé seule se
  déplie, sur sa page, en trois ancres (Tâches du jour, Interrupteurs, Base). En tête, « Chercher ou agir » ouvre la
  palette ; au pied, « Retour à Kairo », le compte (thème, déconnexion) et le bouton de repli.
- **Pastilles, une seule par entrée** : Argent = nombre de paiements refusés ; IA = nombre de travaux en échec ou
  bloqués, sinon un point orange dès 80 % du plafond de dépense (`SPEND_WARN_SHARE`) ; Santé = un point (rouge : la sentinelle a vu
  une panne ; orange : mode sobre allumé ou dernier scan en retard), jamais un nombre ; les quatre autres, rien. Le nom lu par un lecteur
  d'écran le dit en mots (`entryName` : « Argent, 1 paiement refusé »).
- **Repli** : 216 px → rail de 56 px, par le bouton ou ⌘\ (Ctrl \ hors Mac), jamais pendant une saisie. L'état vit sur
  `<html data-admin-side>` et dans `localStorage` sous `kairo.admin.sidebar`, à part de celui de l'app
  (`kairo.sidebar`) ; un script en ligne (`ADMIN_SIDE_BOOT`) le pose avant la première image. La barre ne change
  jamais de largeur : un cache glisse (transform et opacity seuls, 190 ms, courbe des tokens ; immédiat au clavier et
  en mouvement réduit) et la colonne de contenu la suit du même pas (voir « Mouvement »), sauf fiche de Comptes
  ouverte : un transform sur la colonne ré-ancrerait cette fiche fixe. En rail : pictogrammes, pastille au coin, bulle au survol
  (300 ms) ou au focus (aussitôt) avec le nom et le raccourci. De 641 à 920 px le rail est imposé.
- **Téléphone (≤ 640 px)** : barre du bas de 56 px (Vue, Comptes, Santé, Support) et « Plus » (feuille : Argent, IA,
  Journal, retour, compte, thème, déconnexion ; « Plus » résume en mots les pastilles qu'il cache). Cibles de 44 px au
  moins, ⌘K à droite du titre, le sommaire de Santé en puces collantes de 44 px.
- **Raccourcis** : ⌘K chercher ou agir · ⌘\ replier ou déplier · G puis V, C, A, I, S, P, J (Vue d'ensemble, Comptes,
  Argent, IA, Santé, suPport, Journal ; G s'oublie après 1,5 s) · « ? » ouvre la liste dans la palette. Aucun n'agit
  pendant une saisie ni quand la palette ou une feuille est ouverte.
- **Accessibilité** : `<nav aria-label="Sections de l'administration">`, `aria-current="page"` sur la section
  courante, ordre de tabulation = ordre de lecture (« Aller au contenu », marque, recherche, sections et ancres,
  retour, compte, repli, puis la page), focus visible partout, contrastes ≥ 4,5 dans les deux thèmes.
  `aria-keyshortcuts` ne porte que ⌘K et ⌘\ : l'attribut ne sait pas dire une suite de touches (« G V » y voudrait
  dire G ou V), la bulle et « ? » la disent. Le détail et ses règles : « Points de rupture, clavier et accessibilité ».
- **« Vue lecture seule ouverte »** : le bandeau est rendu par la mise en page au-dessus du titre, dans la colonne de
  contenu, jamais dans la barre.
- **En-tête de page** : `components/admin/admin-page-head.tsx` (titre, sous-titre, ⌘K au téléphone).

### Mouvement (finition 2, 14/12/2026)

- **Règle** : seuls `transform` et `opacity` bougent (plus la couleur d'un survol), sur les tokens (`--t-fast`,
  `--t-med`, `--t-modal`, `--t-press`, `--ease`) et `--adm-pulse` (1200 ms, les squelettes, seul token ajouté).
  `admin-motion-css.test.mts` refuse le reste (mise en page, ombre, filtre, `all`, durée en dur) dans `styles/admin*.css`.
- **Ce qui bouge** : le repli et la colonne qui le suit en `transform` (190 ms, le contenu ne passe jamais sous la
  barre) ; la feuille « Plus » (190 ms, 180 à la sortie) ; la fiche d'un compte (190 ms, 180 à la sortie, à la
  souris ou au doigt ; là d'emblée quand la page s'ouvre sur son adresse) ; le trait d'attente, qui suit la barre ; la
  bulle du rail et les survols (120 ms). Un second geste repart de la position à l'écran.
- **Ce qui ne bouge pas, exprès** : la palette, le menu Compte, les pastilles, le changement de section, les lignes
  du registre, la courbe d'Argent, et tout ce qui part du clavier (⌘\, G puis lettre, J et K, Entrée sur une ligne
  ou sur « Plus », Échap). Sous mouvement réduit : aucun déplacement, les fondus de 120 ms restent.
- **Clavier** : G armé, la touche suivante appartient à la barre (écoute en capture, `goChord().taken`).
- **Banc et inventaire** : `docs/plans/admin-v3-finition-2/bench/check_motion.py`, `docs/plans/admin-v3-finition-2.md`.

### Points de rupture, clavier et accessibilité (finition 3, 15/12/2026)

Audit outillé (axe-core, WCAG 2.0/2.1 A et AA, plus des contrôles écrits à la main) des sept sections, de la fiche,
de la palette, de la feuille « Plus » et du menu Compte à 390, 768, 1024 et 1440 : `docs/plans/admin-v3-finition-3.md`
(tableau des constats), banc `docs/plans/admin-v3-finition-3/bench/check_a11y.py`.

- **Points de rupture** (`styles/admin-shell.css`) : au-dessus de 920 px, barre de 216 px ou rail de 56 (repli) ;
  de 641 à 920 px, rail seul (lignes de 44 px au doigt, chaque entrée nommée ; la bulle vient au survol et au
  focus, pas à l'appui long) ; à 640 px et moins, barre du bas + feuille « Plus », marge du bas = barre +
  `safe-area-inset-bottom` + 32 px ; la fiche d'un compte passe devant la barre et garde la même marge à son pied.
  Le registre s'empile sous 788 px (`admin-comptes.css`), les tables sous 640 px (`.adm-stack`), un tableau large
  défile dans son cadre (`.adm-wrap` : `overflow-x: clip`). Mesuré : 0 px de défilement horizontal sur chaque page à
  chaque largeur, au zoom 200 % (1280 → 640 px CSS) et avec l'espacement du texte de WCAG 1.4.12.
- **Clavier** : « Aller au contenu » est le premier arrêt (visible au focus, mène à `#adm-contenu`, la colonne,
  `tabindex="-1"`). Changer de section sans lien de la barre (G puis lettre, la palette, la feuille) laisse le focus
  perdu : il va au `h1` de la page arrivée (`useFocusAfterNav`, `components/admin/admin-sidebar-hooks.ts`), jamais au
  titre d'un squelette ; un focus posé par la personne ne bouge pas. Palette, feuille « Plus » : modales nommées,
  focus piégé (Tab et Maj+Tab), Échap ferme et rend le focus à l'origine. Menu Compte : le focus y entre, en sortir le
  ferme, Échap rend le focus au compte. Confirmation d'un geste (Santé, Support) : ouverte au clavier, Échap replie et
  rend le focus au bouton.
- **Raccourcis d'une lettre (WCAG 2.1.4)** : `G` + lettre, `J` / `K` du registre et `?` ne jouent jamais dans un
  champ (`typingIn`), fenêtre ouverte, ni avec ⌘ / Ctrl / Alt ; « ? » les liste ; « ? » désarme un `G` armé. Ils ne
  se coupent pas : le critère accepte « actifs seulement hors saisie ».
- **Noms lus** : le nom d'un élément contient son libellé visible (WCAG 2.5.3). Une entrée et sa pastille sont
  séparées par une espace (« Argent 1 » visible, « Argent, 1 paiement refusé » lu, `entryName`) ; le rappel `⌘K` et
  les initiales du compte sont dessinés en CSS (`content: attr(data-keys)`, `attr(data-initials)`), pas écrits dans
  le bouton. Une pastille affiche « 99+ » au-delà de 99 (`badgeFigure`), le nom lu garde le nombre exact.
- **Contrastes** : tout texte visible ≥ 4,5:1 (minimum mesuré 4,91 en sombre, 4,82 en clair), anneau de focus
  `--accent` ≥ 5,1:1 sur chaque fond, bord de champ `--field-line` ≥ 3,38:1. `--ink-4` (token global) ne donne que
  4,16:1 sur `--bg-raised` : l'admin ne l'utilise pas sur ce fond (libellés du registre empilé en `--ink-3`).
- **Règles pour la suite** : pas de texte dans un bouton nommé par `aria-label` qui ne soit pas dans ce nom ; un
  changement de section par programme passe par `router.push` (le focus suit tout seul) ; un nouveau raccourci d'une
  lettre passe par `typingIn` et va dans `shortcutList` ; une nouvelle fenêtre = `role="dialog"`, `aria-modal`, focus
  piégé, Échap qui rend le focus ; rejouer `check_a11y.py` (0 violation axe sérieuse ou critique).
- **Restes notés (mineurs)** : cibles entre 24 et 44 px dans les listes au téléphone (conformes à 2.5.8 par leur
  espacement, la ligne du registre répond entière), texte de 11 à 11,9 px (tailles des tokens), tableaux d'Argent,
  d'IA et de Santé sans légende propre (le titre de section les précède), `<aside>` de la fiche sans nom, fond des
  modales non `inert` (`aria-modal` + piège suffisent).

### Budget d'appels (mesuré sur le banc le 14/12, `rpc/admin_*` par chargement entier)

Les deux colonnes sont mesurées, pas relues dans le code : « avant » sur une copie de main (24e3da81) avec
`docs/plans/admin-v3-shell/bench/calls.py`, « après » sur la branche avec `check_shell.py`.

La mise en page lit `admin_overview()` une fois par rendu, sous `cache()` de React (`loadOverview`,
`lib/admin/server.ts`) : la barre et la page qui s'en sert partagent la même lecture. Jamais `admin_health` dans la
mise en page.

| Page | Avant la barre (mesure du 14/12) | Avec la barre | Lus |
|---|---|---|---|
| Vue d'ensemble | 3 | 3 | `admin_overview`, `admin_accounts`, `admin_jobs_health` |
| Comptes | 3 | 3 | `admin_overview`, `admin_accounts`, `admin_accounts_money` (le journal n'y est plus lu) |
| Argent | 2 | 2 | `admin_overview`, `admin_money_detail` |
| IA | 3 | 3 | `admin_overview`, `admin_ai_detail`, `admin_jobs_health` |
| Santé | 2 | 2 | `admin_overview`, `admin_health` (les travaux à reprendre se lisent dans IA) |
| Support | 2 | 3 | `admin_overview`, `admin_health`, `admin_audit_recent` |
| Journal | 1 | 2 | `admin_overview`, `admin_audit_recent` |
| Fiche en lien direct (`?compte=`) | 5 | 5 | les trois de Comptes + `admin_account`, `admin_account_timeline` |

- **D'une section à l'autre** : zéro appel de la barre (la mise en page n'est pas rendue à nouveau), la page ne lit
  que ce qui est à elle. Le préchargement se fait à l'intention (survol posé, focus, appui : `ScreenCache` de l'app),
  jamais à l'apparition (`prefetch={false}` sur chaque lien).
- **Après un geste** : chaque action finit par `refreshAdmin()` (`revalidatePath('/admin', 'layout')`) : la vue
  d'ensemble est relue une fois (les pastilles suivent), la page une fois. Seule exception, voulue : rejouer UN
  travail ne relit rien, sa ligne garde « Remis en file. » sous les yeux ; la pastille d'IA compte donc encore ce
  travail tant que sa ligne reste affichée (elle suit au geste suivant ou au retour sur l'onglet).
- **Retour sur l'onglet du navigateur** : une relecture (`router.refresh()`, la page et la vue d'ensemble) au plus
  une fois par minute (`REFRESH_MIN_MS`) ; ni minuteur, ni temps réel.
- **Limites dites** : la fiche en lien direct reste à 5 appels, comme avant (pas de RPC nouvelle pour les fondre) ;
  l'ancienne adresse `/admin/comptes/<id>` redirige vers la fiche, donc deux requêtes et la vue d'ensemble lue une
  fois par requête (6 appels, 5 avant).

## Ce que montre chaque page

Sept sections, un segment d'URL chacune (adresses dans `lib/admin/nav.ts › ADMIN_HREF`).

**Vue d'ensemble** (`/admin`, première entrée de la barre) : une phrase-relevé (ce qui est rouge, puis ce qui a
bougé depuis l'instantané d'hier), la file « À traiter » (paiements refusés → fiche ; travaux d'IA en échec ou
bloqués → « Rejouer » ; panne de la sentinelle ; dépense d'IA proche du plafond ; offerts qui finissent sous
7 jours → fiche ; scan en retard ; mode sobre) et quatre chiffres (revenu mensuel, abonnés payants, inscrits sur
30 jours, IA du mois face au plafond + fin de mois à ce rythme). Règles pures et testées : `lib/admin/morning.ts`.
Les nombres viennent d'`admin_overview()` (miroir en base, pas Stripe) ; les noms de la file viennent
d'`admin_accounts` et `admin_jobs_health`, lus dans le même `Promise.all` (nombre d'appels fixe, aucun par
ligne) ; ce que les listes ne nomment pas tient dans une ligne « N autres ». Limites connues, sans migration :
les inscrits « depuis hier » sont la différence nette du nombre de comptes ; les listes ne savent pas qui est un
compte interne ; un offert à 100 % de remise n'est que compté. Support : un lien vers la page Support, pas de table.

**Santé** (`/admin/sante`, lot 4, 11/12/2026) : une phrase-relevé (ce qui est à regarder, dans l'ordre de la page),
puis **Tâches du jour** (recherche d'offres, passes de la journée, résumé du matin, sauvegarde, veille des modèles,
contrôle horaire : dernier passage, à l'heure / en retard / jamais, prochain passage ; lues dans le dernier
`sentinel_run` et `scrape_run`, jamais l'API Railway : la sentinelle écrit l'âge de chaque cron dans la métrique
`<service>_age_min` de son étape `crons`), **Interrupteurs** (les quatre de la 236 : aperçu → confirmer → journal
`switch_set`, effet en une minute au plus), **Travaux en attente** (en file et le plus ancien, en cours, bloqués,
échecs sur 14 jours, puis « Voir les travaux à reprendre » vers IA), **Marge de la base** (part du quota Supabase
utilisée face au temps écoulé du cycle, projection en fin de cycle, mode sobre) et un lien **Sentry** (sans jeton).
Depuis l'admin v3 (§ 4 de `docs/plans/admin-v3-recherche.md`) : les suppressions et les comptes suspendus sont dans
**Support** (la phrase-relevé de Santé les nomme encore, « voir Support »), le détail des travaux un par un est dans
**IA** (`#adm-jobs`, trois travaux puis un pli au téléphone : `foldJobs`, `components/admin/jobs-fold.tsx`), et
« Rejouer » par cause ne se fait plus que par la palette (« Rejouer les échecs »). Un seul appel de la page
(`admin_health`), plus la vue d'ensemble de la mise en page ; sans la 248 en base (PGRST202), la page retombe sur
`admin_overview` et le dit. Règles pures : `lib/admin/health.ts` (`admin-health.test.mts`).

**Actions rapides ⌘K** (lot 4, sur toutes les pages) : ⌘K / Ctrl K ou « Chercher ou agir » en tête de la barre. Le module n'est
téléchargé qu'à la demande (⌘ / Ctrl pressé, survol ou focus du bouton), jamais au chargement. Une action, une adresse
ou un nom : la recherche de compte (`admin_account_search`, 2 caractères au moins, 180 ms après la dernière frappe)
alimente Offrir un mois, Voir comme, Suspendre / Rendre l'accès, Ouvrir la fiche ; plus Rejouer les échecs, les
sections et la liste des raccourcis (« ? »). Toujours la même forme : aperçu → Confirmer → l'action serveur existante (`app/admin/actions.ts`, gardée et
journalisée en base). Échap revient d'un cran, le focus reste dans la palette et revient à l'élément qui l'a ouverte ;
pas d'animation d'ouverture. Aucune suppression ici. Règles pures : `lib/admin/palette.ts` (`admin-palette.test.mts`).

**Argent** (`/admin/argent`, lot 3, 11/12/2026) : depuis la base (miroir du webhook), jamais Stripe au chargement.
Cinq chiffres (revenu mensuel, abonnés payants, par abonné, départs du mois « 1 sur 4 », revenu perdu du mois, chacun
avec sa variation sur 30 jours et sa définition au survol), la courbe du revenu mensuel jour par jour sur 90 jours
(`admin_daily` ; aujourd'hui = le revenu en direct ; un jour sans instantané coupe la ligne ; valeur au survol et au
clavier, tableau des valeurs dans un pli), « Ce qui a changé » sur 30 jours (nouveaux, réactivations, départs,
hausses, baisses ; chaque ligne déplie ses comptes vers leur fiche), « À surveiller » (paiements refusés,
renouvellements annuels sous 30 jours, offerts et la fin de leur gratuité), « D'où viennent les abonnés »
(`signup_attribution` des payants) et, en bas, « Détail des paiements » : encaissé et remboursé par mois, lu chez
Stripe **seulement à l'ouverture du pli** (`loadPaymentsAction` → `stripePayments`, factures Kairo et
remboursements rattachés par leur paiement) ; sans clé Stripe, le pli le dit. Deux appels (`admin_overview`,
`admin_money_detail`). Règles pures : `lib/admin/money.ts` (`admin-money.test.mts`).

**IA** (`/admin/ia`, lot 3) : « IA ce mois-ci » en euros (le dollar au survol) face au plafond du service
(`KAIRO_SPEND_CAP_USD`, 50 $ par défaut) et la fin de mois à ce rythme, les échecs du mois et les comptes au
plafond ; « Par usage » (libellés de `jobLabel`, appels, coût, coût par appel) ; « Les plus coûteux » (5 comptes,
coût, revenu, marge, « en perte » en rouge quand un compte payant coûte plus qu'il ne rapporte ; un compte qui ne
paie pas n'est pas « en perte ») ; « Au plafond » (à 80 % ou plus de SON plafond, comme
`scoring/routing.check_quota` : seulement avec un abonnement en cours, 3 jours de grâce après la fin de période ;
`llm_quota`, sinon la valeur posée sur l'abonnement, sinon 4 $ du plan Pro) ; échecs du mois par cause
(`error_kind` en mots) ; puis « Travaux à reprendre » (au téléphone, le même pli que Santé). Trois appels (`admin_overview`, `admin_ai_detail`,
`admin_jobs_health`). Règles pures : `lib/admin/ai-cost.ts` (`admin-ai-cost.test.mts`).

Sans la 247 en base (PGRST202), les deux pages s'affichent quand même : les nombres de la 245, et « Le détail
par compte n'est pas encore lisible en base » à la place des noms ; les échecs retombent sur 14 jours, dits comme tels.

**Comptes** (lot 2, le registre) : liste dense, six colonnes (adresse, abonnement, dernière activité, IA du mois
en €, revenu du mois en €, un signal), une ligne de totaux au-dessus, vues en puces gardées dans l'adresse
(`?vue=` : tous, payants, offerts, refuse, sans-accueil, inactifs, en-perte), tri par en-tête (`?tri=`,
`?sens=`), recherche par adresse. « En perte » = marge du mois négative (un offert qui consomme de l'IA y
entre) ; « Inactifs 14 j » = abonnement en cours sans activité depuis 14 jours. Le signal de paiement refusé
n'est pas répété dans la colonne Signal : la colonne Abonnement le dit déjà. Clavier : j / k parcourent, Entrée
ouvre la fiche, Échap la ferme et rend le focus à la ligne. Règles pures : `lib/admin/accounts.ts` (testées
dans `lib/__tests__/admin-accounts.test.mts`), styles : `styles/admin-comptes.css`.
Appels : `admin_accounts` + `admin_accounts_money` (246) en un `Promise.all` (plus la vue d'ensemble de la mise en
page), aucun appel à Stripe ; sans la 246, le revenu affiche « — » avec une phrase qui le dit.

**Travaux à reprendre** (dans IA) : travaux d'IA en échec depuis 14 jours ou bloqués (en cours depuis plus de 20 min, 7 h pour le CLI
Claude du Mac, ou en file plus d'une heure après leur heure prévue), avec « Rejouer » : le travail repart en file, essais remis à zéro,
erreur effacée (`admin_job_replay`). Le worker le prend à son prochain passage.

**Fiche d'un compte** : panneau latéral de 440 px (`?compte=<id>`, la liste reste visible dès 1024 px, plein
écran sous 640 px ; `/admin/comptes/<id>` redirige vers la même fiche). Dans l'ordre : faits (revenu, coût
d'IA et marge du mois, dernière activité, coût depuis l'inscription, offres notées, candidatures, appels de
Claude sur 30 j), barre des actions existantes (voir comme, offrir des mois, suspendre / rendre l'accès,
Stripe, supprimer), chronologie unique (inscription, accueil, visites, abonnement et ses mouvements), coût
d'IA du mois par travail. Deux appels (`admin_account` + `admin_account_timeline`, 246), par une action
serveur de lecture quand on l'ouvre depuis la liste.

### Coût et revenu

- **Coût IA** : `llm_usage` (une ligne par appel facturé, déjà écrite par le worker avec tokens, modèle,
  `cost_usd` et `user_id`), agrégée par compte dans les RPC. Pas de nouvelle table : la volumétrie
  (quelques centaines de lignes par jour) ne le justifie pas. Le compte du propriétaire passe par son
  abonnement Claude : son coût affiché est celui des rares appels payants.
- **Revenu du mois** : part mensuelle de l'abonnement Stripe, remise déduite. **Depuis l'inscription** :
  factures Kairo payées (EUR) depuis le 01/10/2026. Conversion pour la marge : 1 € = 1,1206 $
  (`USD_PER_EUR`, `lib/admin/admin-core.ts`).
- Aucune page ne lit Stripe à l'affichage (miroir du webhook, 245 à 247) ; seule l'ouverture du « Détail des
  paiements » (Argent) et les gestes sur un abonnement l'appellent. Sans clé Stripe, la page le dit.

### Données de l'admin (migration 245, couche données, appliquée en prod le 11/12)

Lue par la Vue d'ensemble (ci-dessus), la barre et IA / Santé ; tout passe par `admin_overview()`, qui garde les
clés de la 241 et en ajoute : `morning` (instantanés J-1 et J-30, variations), `money` (MRR, MRR du 1er,
payants, offerts et ceux qui finissent sous 7 j, paiements refusés, renouvellements annuels sous 30 j,
départs du mois, mouvements du mois, revenu perdu, MRR 90 j), `ai` (dépense du mois, 7 derniers jours,
projection face à 50 $, les 10 comptes qui coûtent le plus avec leur ratio coût / revenu),
`health` (échecs par catégorie, dernier scan, sentinelle, quota), `signups` (`launch_stats`), `funnel`
(`kairo_funnel`). Un aller-retour, ~60 ms et ~3 Ko compressés sur 200 comptes et 50 k appels d'IA.

- **Montants** : `subscription.amount_cents`, `interval`, `percent_off` / `amount_off_cents`,
  `discount_end`, `gift`, `started_at`, `ended_at`, recopiés par le webhook (`billing_apply_v3`, repli
  v2). Le webhook ne déplie pas les remises : quand l'abonnement en porte une, il la relit chez Stripe
  (lecture seule, 5 s au plus). Une erreur sur les montants n'empêche jamais d'appliquer l'abonnement
  (avertissement au journal, l'instantané rattrape). Rattrapage une fois, au plus tôt :
  `scripts/admin/backfill-subscription.mts` (essai par défaut ; **pas encore lancé au 12/12**, il attend Ben) — un webhook reçu depuis le 11/12 écrit un
  « nouveau » daté du jour pour un abonné ancien, que le rattrapage ne corrige pas.
- **Mouvements du MRR** : `subscription_mrr_event` (nouveau, hausse, baisse, départ, réactivation),
  écrits quand la part mensuelle d'un compte change — par le webhook, ou par l'instantané du jour
  (remise ou essai finis sans événement, compte supprimé avant le webhook « deleted »). `account_id` sans
  clé étrangère : survit au compte (exception écrite dans `docs/TENANCY.md` § 2).
- **Départs du mois** (logo churn) : même règle que la v1 (`churnOfMonth`), sur la ligne `subscription` du
  compte : un réabonnement dans le mois efface le départ, et un abonné en mois offerts qui résilie compte.
- **Instantané** : `admin_daily`, une ligne par jour UTC, écrite par `kairo-digest` (`admin_daily.py`,
  étape tolérée après le relevé du quota).
- **Échecs** : `llm_job.error_kind` ∈ network, quota, cap, unreadable, access, interrupted, unknown.
- Mêmes règles en SQL et en TypeScript (`factsFromRow`, `monthlyShareCents`, `churnOfMonth`,
  `mrrMovement`, `spendProjection`, `costRevenueRatio`, `sinceYesterday` dans `lib/admin/admin-core.ts`),
  vérifiées par les mêmes chiffres (`admin-core.test.mts`, `scraper/tests/test_admin_v2_db.py`).
- Non exportés dans « Mes données » : les nouvelles colonnes de `subscription` (le catalogue d'export garde
  sa liste de la 241) — à ajouter si Ben le veut, en redéfinissant le catalogue.

### Pages Argent et IA (migration 247, lecture seule, appliquée en prod le 11/12)

Deux fonctions gardées (`kairo_private.admin_guard()`, propriétaire seul, jamais un jeton MCP), `security definer`,
rien d'écrit : `admin_money_detail()` → `movements_30d` (500 au plus, l'adresse quand le compte existe encore),
`renewals`, `payment_failed`, `gifts`, `paying_sources` ; `admin_ai_detail()` → `by_kind` (coût et appels du
mois, une ligne d'avant la 018 compte pour un appel), `at_cap`, `failed_by_kind` (mois civil UTC). Retour arrière :
`supabase/rollback/247_admin_money_ai_down.sql`. Le plafond de 4 $ est recopié de `scoring/plans.py`
(`SPEND_CAP_USD_PER_MONTH`) : à changer aux deux endroits. Tests : `scraper/tests/test_admin_money_ai_db.py`.
Limites connues : au-delà de 500 mouvements sur 30 jours, « Ce qui a changé » serait tronqué sans le dire ; les
dates des listes sont en heure de Zurich, la courbe et les mois du détail Stripe en UTC.

### Santé et actions rapides (migration 248, appliquée en prod le 11/12)

Trois fonctions gardées (`kairo_private.admin_guard()`, propriétaire seul, jamais un jeton MCP), `security definer`,
`search_path` vide. `admin_health()` (lecture) : dernier `sentinel_run` (et son étape `crons`), dernier scan et
dernière passe de la journée planifiés, file de l'IA (`kairo_private.job_stuck`), échecs sur 14 jours par
`error_kind` (200 identifiants au plus par cause, pour « Rejouer »), quota de la base, interrupteurs, suppressions
non terminées, comptes suspendus. `admin_account_search(p_query, p_limit)` (lecture) : adresse ou nom, 2 caractères
au moins, `%` et `_` pris à la lettre, sans les comptes internes, 20 au plus. `admin_switch_set(p_name, p_enabled)`
(écriture) : seulement les quatre interrupteurs, rien si l'état ne change pas, sinon `kairo_switch_set` puis
`admin_log('switch_set')` (la contrainte du journal est élargie à `switch_set`). Retour arrière :
`supabase/rollback/248_admin_health_down.sql`. Tests : `scraper/tests/test_admin_health_db.py`. La métrique
`<service>_age_min` vient de la sentinelle (elle suit main, code du lot 4 fusionné le 11/12) ; si elle manque, la
tâche s'affiche « Non vérifiée ».

Retard d'une tâche (lot 5, `lib/admin/health.ts › taskState`) : la **mesure** d'abord. Quand la sentinelle a
mesuré l'âge du dernier passage (`*_age_min`), la tâche est jugée sur cette mesure, à l'heure du contrôle et avec la
même règle que la sentinelle (`railwayProblems` : créneau dû = horaire 90 min avant, retard s'il précède le créneau
de plus de 5 min) ; ensuite seulement le nom de la tâche dans la phrase de l'étape, puis l'horaire. Raison : la phrase
est coupée à 300 caractères (`notify.ts`), donc au-delà de trois tâches en retard les dernières n'y sont plus
nommées ; la page le dit (« Le contrôle horaire a vu plus de retards que sa phrase n'en nomme… ») et les tâches
non mesurées restent « Non vérifiée ».

### Support et Journal (admin v3, 13/12 : aucune migration, aucune RPC nouvelle)

Deux pages du propriétaire (`docs/plans/admin-v3-recherche.md` § 5 et 7), entrées de la barre depuis le 14/12.
Garde inchangée : celle du layout (`adminSupabase()`, tout autre compte reçoit la page introuvable) et celle
de chaque RPC (`admin_guard`). Les blocs « Suppressions » et « Comptes suspendus » ont quitté Santé et le pli
« Journal » a quitté Comptes (un lien « Journal des gestes » y mène) : ils ne vivent plus qu'ici.

- **`/admin/journal`** : les gestes d'admin, du plus récent au plus ancien, un bloc par jour (heure de Zurich,
  date entière en infobulle), ce qui a été fait (`auditLabel`) et pour qui (lien vers la fiche ; « compte supprimé »
  sans lien). **Un appel de la page** : `admin_audit_recent(100)`. La base plafonne à 100 : au plafond la page le dit (« Les 100
  derniers gestes… »), pas de pagination. Vues dans l'adresse (`?vue=comptes|travaux|interrupteurs`), comptées et
  filtrées sur ce qui est déjà lu (aucun appel de plus). Règles : `lib/admin/journal.ts` (`auditFamily`,
  `journalDays`, `journalReading`). Une action inconnue reste visible sous « Tous », dans aucune famille.
- **`/admin/support`** : phrase-relevé (« Rien à traiter… » / « 1 suppression arrêtée, 2 comptes suspendus. », rouge
  s'il y a une suppression arrêtée), puis : **Messages** (lien vers la boîte Gmail filtrée, `SUPPORT_INBOX_HREF` ;
  aucun compteur, Kairo ne garde pas les messages ; la limite du formulaire en une phrase, `SUPPORT_RATE` = la règle
  `('support', 5, 3600)` de la 240, recopiée faute de lecture gardée et tenue par un test qui relit la migration) ;
  **Trouver un compte** (la recherche de la palette, `admin_account_search`, à la saisie seulement, par
  `findAccountsAction` qui dit un échec au lieu de le montrer comme « aucun compte » ; puis « Écrire »,
  « Ses messages », la fiche, et « Autres gestes… » qui ouvre la palette sur ce compte : pas de second moteur) ;
  **Suppressions de compte** (`DeletionsList`, les arrêtées d'abord) ; **Comptes suspendus** (raison, date,
  « Rendre l'accès… » : aperçu, confirmation, journal, par `admin_account_unblock`) ; **Gestes récents** (les 8
  derniers de la famille « comptes » : mois offerts, suspensions, vues lecture seule, suppressions) et « Tout le
  journal » (`/admin/journal?vue=comptes`). **Deux appels de la page, en parallèle** : `admin_health()` et `admin_audit_recent(100)`. Règles :
  `lib/admin/support-page.ts`. Si `admin_health` manque (avant la 248) ou échoue, la page tient : une phrase par bloc.
- **Chargeurs** : `lib/admin/server-pages.ts` (`loadJournal`, `loadSupport`), à part de `server.ts`. Une lecture en
  échec rend `null` et une phrase à l'écran, jamais un écran cassé ; `loading.tsx` montre le squelette de la page
  (`components/admin/skeletons.tsx`, voir « Les trois états d'un bloc »).
- **Y aller** : la barre (G P, G J), la palette ⌘K (« Aller à Support », « Aller à Journal ») ; Vue d'ensemble ›
  ligne Support › « Ouvrir Support » ; Comptes › « Journal des gestes ».

### Registre des comptes (migration 246, lecture seule, appliquée en prod le 11/12)

`admin_accounts_money()` : une ligne par compte compté (hors propriétaire et robot interne), avec la part
mensuelle, l'offert et sa date de fin, le paiement refusé et le rythme ; elle est lue dans
`kairo_private.admin_money`, le miroir du webhook. `admin_account_timeline(p_user)` : la ligne d'abonnement
du compte et ses mouvements du MRR (les 50 derniers). Les deux fonctions sont `security definer`, avec
`admin_guard()` et un `search_path` vide ; ni table ni écriture. Retour arrière :
`supabase/rollback/246_admin_registry_down.sql`. Tests : `scraper/tests/test_admin_registry_db.py`.

### Les trois états d'un bloc (admin v3, finition 1, 14/12 : aucune migration, aucune RPC, aucun appel de plus)

Un bloc de l'administration montre son contenu, ou dit lequel de trois états il traverse. Une seule forme pour
les trois, partout : `components/admin/block-state.tsx` (`AdminState`, `UnreadNote`), classe `adm-state` et attribut
`data-state`, styles dans `styles/admin-etats.css`. Plan, inventaire bloc par bloc et captures de chaque état :
`docs/plans/admin-v3-finition-1.md` et `docs/plans/admin-v3-finition-1/`.

- **En lecture** : un `loading.tsx` par section, squelette à la forme de la page (`components/admin/skeletons.tsx`,
  un par section). Il reprend le balisage et les classes de la page ; ce qui est déjà vrai est écrit pour de bon
  (titre, sous-titre, titres de section, en-têtes de colonnes), seul ce qui vient de la base est une barre (`Bar`,
  classe `adm-sk`). `main` porte `aria-busy` et une phrase pour lecteur d'écran. Les barres n'apparaissent qu'après
  190 ms, en CSS (`adm-sk-in`, délai `--t-med`, sans minuterie) : une page rapide ne montre jamais de squelette. La pulsation ne joue
  que sous `prefers-reduced-motion: no-preference`. Dans un tableau, les barres ont une largeur fixe en `ch`
  (`CELL_W`) : un pourcentage ne pèse rien dans le partage des colonnes. La Vue d'ensemble vit dans le groupe de
  routes `app/admin/(vue)/` pour que son `loading.tsx` ne serve qu'à elle. La fiche d'un compte réserve ses
  quatre chiffres pendant sa lecture (`PANEL_FACTS`).
- **Vide** (`data-state="empty"`) : une phrase qui dit ce qu'il n'y a pas et, s'il existe, le geste qui le remplit.
  Pas de point d'exclamation, pas d'identifiant, aucun chiffre qui ne vienne de la base. La courbe du revenu sans
  rien à tracer (aucun relevé, ou un seul jour) le dit dans son cadre (`curveNote`). Ce qui ne sert qu'à des
  lignes s'efface avec elles (Comptes : rappel des touches, tri au téléphone).
- **Lecture ratée** (`data-state="failed"`, en ambre et en toutes lettres) : le bloc le dit à sa place, le reste
  de la page s'affiche. La phrase vient de `notRead` (`lib/admin/admin-core.ts`) : un bloc passe par `UnreadNote`,
  qui la compose (`unreadLine`). `data-state="missing"` : pas encore lisible ici (fonction absente de cette base,
  ou paiement pas branché), phrase de `notYet`.
- **Vide n'est pas non lu** : règle pure, testée (`Reading<T>` : lu, absent, raté ; `unreadOf` ; `unreadLine` ;
  `cellNote` pour une cellule de tableau ; tests `admin-core`). Une lecture ratée ne rend jamais « 0 » ni une
  phrase d'état vide. Même règle au registre : sans le revenu par compte, la vue « En perte » ne se compte pas
  (puce « — ») et sa liste dit que la marge est inconnue (`viewCounts`, `registryEmpty`, tests `admin-accounts`).
- **Lectures bloc par bloc** : `lib/admin/server.ts` rend un `Reading` par lecture ; une RPC en échec ne fait plus
  tomber la page. Une section dont tous les blocs partagent la même lecture ratée le dit une fois (Argent ›
  À surveiller).
- **La barre** : la mise en page lit `admin_overview` (une fois, `cache()`) avant de s'afficher, comme depuis la #271.
  Au chargement direct d'une adresse, le squelette arrive donc avec la barre et ses pastilles, une fois cette lecture
  faite ; d'une section à l'autre, la mise en page n'est pas rendue à nouveau et il arrive tout de suite. Passer la
  lecture en cours à la barre (une promesse) a été essayé puis retiré : après un geste, l'ancien affichage restait
  parfois en place (mesures dans `docs/plans/admin-v3-finition-1.md` § « Rendre l'accès »). Vue d'ensemble illisible :
  l'erreur est tracée (`logEvent`) et Argent, IA et Santé portent un point neutre, « état non lu » (`navBadges`).
- **Après un geste, une seule relecture** : la réponse d'une action qui finit par `refreshAdmin()` contient déjà la page
  à jour. Jamais de `router.refresh()` derrière : deux relectures empilées peuvent laisser l'ancien affichage à l'écran.
- **L'imprévu** : `app/admin/error.tsx`, sous la mise en page. La garde du propriétaire a déjà passé (un autre
  compte a reçu la page introuvable avant d'y arriver) ; la barre reste, la page dit qu'elle n'a pas pu s'afficher
  et propose « Réessayer », qui relit les données (`router.refresh()`) avant de rendre la page.
- **Ce qui bouge encore à l'arrivée de la page**, mesuré par le banc et dit plutôt que masqué : une phrase de
  tête plus longue que sa réserve d'une ligne (alerte, téléphone) pousse la suite ; une liste de longueur variable
  a dans le squelette une taille type. Le décalage cumulé (`layout-shift`) entre squelette et page est mesuré à 0
  sur les sept sections, à 1440 et 390.

## Les actions (toutes au journal)

| Action | Effet | Journal |
|---|---|---|
| Rejouer un travail | `llm_job` remis en file | `job_replay` |
| Rejouer une cause / tout (Santé, ⌘K) | chaque travail rejoué un par un (300 au plus) | `job_replay` par travail |
| Couper / rallumer un interrupteur | `kairo_switch_set` | `switch_set` |
| Suspendre l'accès | ligne `account_block` : le compte arrive sur « Ton accès est suspendu » (export et suppression restent possibles), plus aucune IA, aucun e-mail du jour, aucune notation (`kairo_blocked_accounts()` lu par `scoring/routing.py`, cache 30 s). Stripe n'est pas touché | `account_block` |
| Rendre l'accès | ligne supprimée | `account_unblock` |
| Offrir N mois | voir ci-dessous | `gift_months` (mois, façon, date de fin) |
| Voir comme ce compte | vue lecture seule, 30 min | `view_as_start` / `view_as_stop` |
| Ouvrir dans Stripe | lien vers le client (tableau de bord test ou live selon la clé) | — |
| Supprimer le compte | la procédure de Réglages (chantier compte-legal, `deleteAccountAsOwner`, migration 240) : abonnement résilié, client Stripe, fichiers, données, e-mail de confirmation | `account_delete` (demandée AVANT, arrêtée + étape si elle échoue ; la fin est dans `account_deletion`) |

Le propriétaire ne peut ni se suspendre (contrainte en base) ni s'offrir de mois, ni se voir, ni se
supprimer lui-même. **Supprimer** : seulement à la demande écrite de la personne (elle peut aussi le faire
seule dans Réglages) ; l'adresse du compte est à retaper, revérifiée côté serveur. Sans la migration 240 en
base, la suppression s'arrête « avant de commencer » et le compte reste entier.

### Offrir N mois (1, 2, 3, 6 ou 12)

Le brief disait « coupon Stripe ». Écart assumé : un coupon posé sur l'abonnement **remplace** ses remises
(code promo de lancement, parrainage), et sur un annuel il offrirait l'année entière. La façon est lue chez
Stripe au moment de l'envoi (pas dans la base, qui attend le webhook), et la fiche l'annonce avant :

- **abonnement en cours** (mensuel ou annuel, payé, offert, en essai, en retard de paiement) : l'échéance est
  repoussée de N mois depuis la fin de ce qui est déjà payé (`trial_end`, sans prorata). Rien n'est prélevé
  d'ici là ; ensuite le prix reprend, remises comprises. Un abonnement offert prolongé reste borné.
- **aucun** : un abonnement offert (`trial_end` à N mois, `cancel_at` à la même date,
  `missing_payment_method: cancel`) : il s'arrête à son terme même si une carte est restée chez Stripe ;
  aucun prélèvement possible. Marqué `metadata.gift = "admin"` : compté « Offert », jamais dans le MRR ni le
  churn.

Deux envois simultanés n'en font qu'un (clés d'idempotence Stripe, client créé une seule fois par compte) ;
un second envoi ensuite prolonge le même abonnement. Essayé en mode test Stripe le 06/12 (abonnement offert
borné et sans facture malgré une carte enregistrée, double envoi = un seul abonnement, échéance repoussée
avec code promo gardé, sans facture de prorata). Si le journal refuse l'écriture après le oui de Stripe,
l'écran le dit (« note-le à la main ») et l'erreur part dans les journaux.

## Vue lecture seule (« voir comme »)

« Ouvrir la vue » pose un cookie httpOnly (`__Host-kairo-view-as` en https, 30 min) et ouvre l'app. Le
serveur de l'app, pour le propriétaire seulement, ajoute l'en-tête `x-kairo-view-as: <id>` à ses requêtes ;
`kairo_pre_request()` remplace alors les claims par ceux du compte visé (RLS et paywall compris) ET met la
transaction en lecture seule : Postgres refuse toute écriture, fonctions `security definer` comprises
(code 25006). Un bandeau en bas de l'écran le dit et ferme la vue.

La base n'ouvre la vue que si le journal porte un `view_as_start` du propriétaire sur ce compte de moins de
30 minutes, sans `view_as_stop` après : un jeton du propriétaire volé, seul, n'ouvre aucun compte, et
« Quitter la vue » la referme aussi en base.

Garanties en plus : le middleware refuse toute requête non GET pendant la vue (actions serveur comprises,
sauf `/admin`, la sortie de la vue et la déconnexion, qui efface aussi le cookie de la vue) ; le client du
navigateur n'envoie que des lectures (avec l'en-tête) et refuse le reste avant le réseau ; un jeton MCP
(`client_id`) ou un autre compte qui pose l'en-tête est refusé (42501).

Limites connues, assumées :

- une **lecture faite par action serveur** ou par `POST /lecture/*` (rare : quelques panneaux qui chargent à
  la demande) échoue pendant la vue, avec le message de lecture seule ;
- **Storage** (fichiers privés : CV, captures) n'est pas couvert par la base : la vue ne les ouvre pas ;
- les écrans hors base (état du Gmail connecté, Stripe du compte) montrent ceux du propriétaire ou rien.

Suspension : les données se ferment tout de suite (RLS, `kairo_has_access()`) ; l'écran « suspendu »
arrive en 1 min au plus (cache du middleware), le worker s'arrête en 30 s, une liste déjà en cache côté
Claude (MCP) peut rester visible 5 min. Une personne suspendue qui supprime son compte et se réinscrit repart sans suspension
(nouveau compte) : la suspendre à nouveau.

## Vérifier

- Tests : `cd app && npx tsx --test src/lib/__tests__/{admin-core,view-as,view-as-browser,paywall-view}.test.mts` ;
  base à deux comptes : `scraper/tests/test_admin_backoffice_db.py`, `test_admin_v2_db.py`, `test_admin_money_ai_db.py` et `test_admin_health_db.py` (Postgres local) ; plafonds et comptes suspendus :
  `scraper/tests/test_spend_caps.py`.
- Tout `/admin` (lot 5) : `docs/plans/admin-lot-5/bench/run.sh` (base locale, données des lots 3 et 4 + parcours
  inventé ; vitesse de chaque RPC de lecture sous `authenticated` avec un vrai jeton, refus pour un non-propriétaire ;
  Playwright sans fenêtre 1440 et 390 sur les pages, la fiche et la palette : débordement, console, liens
  support, parcours, travaux empilés, non-propriétaire → 404 ; captures dans `docs/plans/admin-lot-5/`). Tests purs :
  `admin-support`, `admin-funnel`, `admin-health`, `admin-palette`.
- Barre latérale (admin v3) : le même banc avec `KAIRO_SIM_TRACE=1` et
  `KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-v3-shell/bench/check_shell.py`, seul dans son passage (il bascule un
  interrupteur et le remet). Sept sections à 1440, 1280, 768 et 390 : état de la barre, débordement, 11 px, aucun
  identifiant ; pastilles et noms lus ; contrastes dans les deux thèmes ; repli (propriétés animées, durée, trajet lu
  par l'API Web Animations, reprise en route, travail du fil principal, immédiat au clavier et en mouvement réduit,
  décalage cumulé 0 au rechargement en rail) ; clavier (bulle, G puis lettre, « ? », ordre de tabulation, focus) ;
  appels par page, entre sections, après un geste, au retour sur l'onglet ; bandeau « Vue lecture seule » ; fiche à
  1280 ; feuille « Plus » ; non-propriétaire et visiteur sans session sur chaque adresse. Le navigateur sans écran ne
  rend qu'une douzaine d'images par seconde sur cette machine, même sur une page vide : le rythme d'images ne s'y
  mesure pas, le banc relève à la place ce qui ne dépend pas de la cadence. Captures : `docs/plans/admin-v3-shell/`.
  Les appels seuls (pour comparer deux branches) : `docs/plans/admin-v3-shell/bench/calls.py`.
- Pages Support et Journal (admin v3) : le même banc avec `KAIRO_SIM_TRACE=1` et
  `KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-v3-pages/bench/check_pages.py` (gestes inventés au journal ; 1440 et 390 :
  appels comptés par la passerelle, Support 3 et Journal 2, la vue d'ensemble de la barre comprise ; 11 px, cibles de 44 px, aucun identifiant à l'écran ;
  non-propriétaire et visiteur sans session → page introuvable, aucun appel ; « Rendre l'accès » en trois temps ;
  chargement, erreur de lecture, plafond des 100, état vide ; captures dans `docs/plans/admin-v3-pages/`). Tests purs :
  `admin-journal`, `admin-support-page`, `admin-palette`.
- Chargements, états vides, lectures ratées (admin v3, finition 1) : le même banc avec
  `KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-v3-finition-1/bench/check_states.py` (sept sections et la fiche, 1440 et
  390 : squelette obtenu en ralentissant la base, décalage cumulé et géométrie entre squelette et page, budget
  d'appels par page, lecture ratée en retirant le droit d'exécuter une fonction puis en le rendant, vide en effaçant
  les données du banc, en dernier ; `KAIRO_STATES_PHASES` choisit les étapes ; captures dans
  `docs/plans/admin-v3-finition-1/`). Tests purs : `admin-core`, `admin-nav`, `admin-accounts`.
- Responsive et accessibilité (admin v3, finition 3) : le même banc avec `KAIRO_SIM_TRACE=1` et
  `KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-v3-finition-3/bench/check_a11y.py` (axe-core lu dans `KAIRO_AXE_JS`, hors du
  dépôt : `npm i axe-core@4` dans un dossier temporaire ; sans lui, seuls les contrôles écrits à la main tournent).
  Sept sections et la fiche à 390, 768, 1024 et 1440 ; palette, feuille, menu, confirmation ; clavier, zoom 200 %,
  espacement du texte, couleurs forcées, contrastes des deux thèmes ; `KAIRO_A11Y_PHASES` choisit les étapes,
  `KAIRO_A11Y_SHOTS=1` prend les captures (webp ≤ 300 Ko dans `docs/plans/admin-v3-finition-3/`).
- Pli des travaux (IA et Santé) : le même banc avec `KAIRO_BENCH_EXTRA=$PWD/docs/plans/admin-ia-deps/jobs_fold_check.py`.
- Santé et ⌘K : `docs/plans/admin-lot-4/bench/run.sh` (même banc, données de santé inventées ; Playwright sans fenêtre
  1440 et 390 : débordement, console, interrupteur et rejouer de bout en bout, parcours clavier de la palette, focus
  gardé et rendu, temps d'ouverture, non-propriétaire → 404 ; captures dans `docs/plans/admin-lot-4/`).
- Pages Argent et IA : `docs/plans/admin-lot-3/bench/run.sh` (base locale, PostgREST, faux Auth, données inventées,
  Playwright sans fenêtre 1440 et 390 : survol et clavier sur la courbe, comptes dépliés, pli sans Stripe,
  non-propriétaire → 404 ; captures dans `docs/plans/admin-lot-3/`).
- Banc local (headless, base locale) : `scripts/perf/fluidite-bench.sh` avec `PGRST_DB_PRE_REQUEST=public.kairo_pre_request`,
  parcours complet (404 pour un abonné, page du propriétaire, rejouer, suspendre / rendre, vue lecture seule
  avec écriture directe refusée, mobile 390 px) : 26/26 le 06/12.
- Mois offerts : essayés contre Stripe en mode test (paramètres exacts de `giftMonthsTo`, clients jetables
  supprimés ensuite).
