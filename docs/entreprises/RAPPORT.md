# Entreprises — « chaque entreprise où j'ai postulé, Ctrl+F » (21/10/2026)

Demande de Ben (21/10, relayée par Cowork) : « une grande page qui recense chaque entreprise à laquelle j'ai postulé : le logo, quand j'ai postulé, jusqu'où c'est allé […] comme un grand tableau Excel […] surtout Ctrl+F », et sur chaque offre « un petit truc qui précise quand ils m'ont recalé la dernière fois, pour que je ne postule pas dix fois au même internship ». Pour tous les comptes. **Aucune migration**, aucune route API, aucune IA, aucun effet sur la note. Vocabulaire : `CONTEXT.md` (entreprise, historique, étape atteinte, blocage, délai et date de recandidature, **même poste**, **page Entreprises**).

## Ce qui change

**Page Entreprises** (`/entreprises`, sidebar sous le Pipeline, ⌘K « Aller aux Entreprises »)

- Un vrai tableau : une ligne par candidature envoyée, groupée par entreprise sous une **ligne de synthèse** (combien, combien en cours, dernière issue, dernier refus, où ça a bloqué, repostuler dès le …, délai, « en process »). Colonnes : Entreprise · Poste (type, lieu, lien « Annonce » dessous) · Envoyée le · Étape atteinte · Issue · Refus le · Où ça a bloqué · Repostuler. Tout tient à l'écran en 1440 ; plus étroit, le tableau défile dans sa zone (jamais la page), en-tête et colonne Entreprise figés.
- **Ctrl+F** : toutes les lignes sont dans la page (ni virtualisation, ni groupe replié, ni texte au seul survol, rien de rogné : les cellules s'enroulent). La synthèse écrit tous les noms de l'entreprise en clair (« Amazon · Amazon Web Services (AWS) · AWS » : son organisation du Réseau, puis les noms des offres), chaque ligne redit le nom de l'entreprise et celui de l'offre s'il est autre — Ctrl+F « amazon » s'arrête sur la synthèse ET sur chaque candidature, la ligne AWS comprise (vérifié par `window.find` dans Chrome).
- **Filtrer** (« / » pour y aller, Échap pour vider) : chaque mot doit se lire dans l'entreprise (nom, autres noms) ou dans la ligne (poste, lieu, étape, issue, blocage, raison notée) — « hackerrank » ne garde que la ligne du test. **Tri** par en-tête (`aria-sort`) : les lignes dans leur entreprise, puis les entreprises par leur première ligne ; une case vide toujours à la fin. **Grouper par entreprise** (interrupteur) : à plat, toutes les lignes triées ensemble. **Avec la Wishlist** : éteint par défaut (la page dit « où j'ai postulé »).
- **Export CSV** : ce qui est affiché, une ligne par candidature, séparateur « ; » (Excel en français), dates AAAA-MM-JJ, toutes les colonnes (type, lieu, délai, en process, adresse de l'annonce compris) ; une cellule qui commencerait une formule est précédée d'une apostrophe.
- **Étape atteinte et blocage** lisent aussi la page Entretiens (142) : un test en ligne rattaché à la candidature dit sa plateforme (« Test en ligne · HackerRank », « Refus après le test HackerRank ») ; plusieurs entretiens techniques se comptent. La date d'un entretien ne déplace jamais la date d'où part le délai (même règle que le serveur du copilote). Un entretien noté **sans candidature dans Kairo** (processus d'avant Kairo) a sa ligne dans son entreprise, « Noté dans Entretiens, sans candidature dans Kairo », lien vers l'entretien.
- **Logo** : la tuile d'initiales, et l'icône publique du site de l'employeur posée dessus une fois chargée — **seulement** quand l'annonce prouve ce site (page carrière du registre, `ats:` / `custom:`, servie par le domaine de l'employeur : Pinterest, Optiver, Databricks, Jane Street, Citadel, Millennium, Microsoft, SIG…). Jamais une plateforme (Greenhouse, Workday, Oracle…), un agrégateur (LinkedIn, Indeed) ni une adresse donnée par la personne ; jamais deviné depuis un nom ; rien de copié ni gardé (le navigateur la demande au site, sans référent). Exception à la règle « jamais d'image distante » de `DESIGN.md`, écrite.

**La marque sur chaque offre** (Inbox, Aujourd'hui, fiche, ⌘K, file « À envoyer ») — `lib/company-history.ts`

- La dernière issue et sa date en clair : « Refus le 12/03 pour SDE Intern · repostuler dès le 12/09 », « … · tu peux repostuler », « … · une candidature par saison », « Postulé le 01/02 pour SDE Intern · sans nouvelles », « Offre reçue le 10/06 pour … », « Candidature en cours pour … ». L'année se dit quand ce n'est pas celle d'aujourd'hui (« repostuler dès le 12/03/2027 » : jamais deux « 12/03 » qui se confondent). L'intitulé est coupé au mot dans la marque (28 caractères), en entier dans le détail.
- **Le même poste** (même intitulé comparable : sans casse, accents, ponctuation, mention de genre ni année — l'égalité seulement) se dit plus fort, ton `same` (fond ambre plus marqué, gras ; jamais rouge) : « Même stage que le refus du 12/03 · repostuler dès le 12/12 », « Déjà postulé à ce même stage le 03/10 ». « stage », « poste » ou « programme » selon le type de l'offre.
- **Le copilote demande** avant de préparer le même poste qu'une candidature déjà partie, même sans délai connu : « Tu as déjà postulé à ce même stage chez Amazon : refus le 12 mars. Préparer quand même ? » — la fiche (la question existante), la file (hors du lot, « même stage que le refus du 12 mars chez Amazon : confirme depuis la fiche ») et le serveur (409 `reapply_too_early` sans `confirm_reapply: true`). Jamais un blocage.
- Vu d'une offre, l'entreprise se dit sous le nom de l'offre (« Tes candidatures chez Amazon », plus « chez Amazon Web Services (AWS) » quand la plus récente était chez AWS).
- **⌘K** : un groupe « Entreprises » (où une candidature est partie, par son nom ou un alias explicite) qui mène à la page filtrée ; chaque offre porte sa marque à droite.
- **Clic sur l'entreprise depuis une offre** : le nom de l'entreprise de la fiche est un lien vers `/entreprises?q=<entreprise>` ; le panneau d'historique a « Voir dans Entreprises ».

## Décisions prises par défaut (à confirmer par Ben)

1. **« Même poste » = même intitulé, l'année mise à part** (« SDE Intern 2026 » = « SDE Intern 2027 »). Une autre ville ou une autre saison dans l'intitulé est un autre poste. La même adresse d'annonce n'ajoute rien (c'est la même offre, déjà écartée ; deux offres distinctes à la même adresse générique « /careers » seraient un faux « même poste »). Le cluster du catalogue (`cluster_key`) exige déjà le même intitulé.
2. **« Retiré » (issue)** : Kairo n'a pas d'étape « je me suis retiré » (il faudrait une migration). La page dit « En attente · annonce retirée » quand l'annonce d'une candidature en attente a été retirée (125). Si tu veux noter un retrait de ta part : une étape de plus (migration 180), à décider.
3. **« Refus le … »** et non « Refusé le … » : neutre (la page sert à tous les comptes) et le mot de l'historique existant.
4. **La synthèse dit la dernière ISSUE** (refus, sans nouvelles, offre — `CONTEXT.md`), pas la dernière candidature : chez Amazon avec un refus en mars et AWS en cours, « Refus · 12/03/2026 ».
5. **La Wishlist** n'est pas dans le tableau par défaut (interrupteur). Les entretiens sans candidature, si.
6. **Le copilote demande aussi pour le même poste encore en cours** (« Déjà postulé à ce même stage le 03/10, toujours en cours ») — une double candidature à un AUTRE poste reste dite sans question (décision du 20/10).
7. **Logo** : l'icône du site de l'employeur quand l'annonce le prouve ; sinon les initiales. Revenir aux seules initiales = une ligne (ne plus passer `domain` à `CompanyLogo`).
8. **Le clic sur la marque** d'une liste ouvre toujours la fiche sur l'historique (choix du 20/10) ; c'est le nom de l'entreprise dans la fiche, le panneau et ⌘K qui mènent à la page Entreprises. Le nom de l'entreprise dans une rangée de l'Inbox n'est pas devenu un lien (un arrêt clavier de plus par rangée, et la PR #78 refait ces rangées).

## Vérifications (CI GitHub en panne de facturation : rejouée en local, base jetable)

- `tsc --noEmit`, `eslint src` : propres.
- `npm test` avec Postgres local (stub auth + migrations 001 → 170) : **1 064 réussis**, 0 échec (6 sautés : les tests de bout en bout, lancés à part ci-dessous). Nouveaux : 12 tests du tableau (`company-book.test.mts` : regroupement, alias en clair, Wishlist, synthèse, entretiens sans candidature, annonce retirée, filtre, tris, CSV et formules, logo prouvé ou non), 11 de l'historique (même poste, date, année, plateforme du test, question du copilote), 1 de la file, 1 du serveur du copilote (409 pour le même poste).
- Bout en bout à deux comptes (PostgREST 16.4 local) : `tenancy-rest` 14, `capture-rest` 4, `interviews-rest` 3, `prep-rest` 4, `agenda-rest` 3, `reseau-chemins-rest` 5, `cv-rest` 6, `paywall-rest` 5 — tous verts. Le scraper n'est pas touché.
- `next build` (mode démo) : propre, `/entreprises` 4,1 kB.
- Playwright sur le build (mode démo, scénario Amazon : refus en mars après un test HackerRank, le même stage 2027 dans l'Inbox, AWS en alias explicite) : 1440 et 390, sombre et clair, **aucun défilement horizontal de la page** ; Ctrl+F « amazon » → synthèse + 2 candidatures (AWS comprise) ; Tab → filtre, interrupteurs, export, zone du tableau ; Entrée sur « Refus le » → `aria-sort="descending"` ; filtre « hackerrank » → 1 ligne ; CSV téléchargé (20 lignes, en-tête, ligne Amazon complète) ; vue à plat ; fiche → lien « Amazon » → `/entreprises?q=Amazon` (3 lignes) ; ⌘K « amazon ».
- Contrastes mesurés (fond réel, tokens) : marque « même poste » 8,15:1 sombre / 5,75:1 clair (4,08 avant correction) ; « dès le » 8,60 / 4,98 ; sous-lignes 5,47 / 6,30 ; en-têtes 5,82 / 5,78.

Captures : `docs/entreprises/captures/` (page, page filtrée sur Amazon, marque de l'Inbox, fiche, ⌘K ; 1440 et 390 ; sombre et clair).

## Ce que Ben doit tester (après déploiement)

1. `/entreprises` : Ctrl+F (⌘F) « optiver », « pinterest », « citadel » — chaque candidature est trouvée, avec sa date, son étape, son issue.
2. Une offre d'une entreprise où tu as été refusé (ou passe une carte en « Refus ») : la marque dit « Refus le JJ/MM pour … » ; une offre au même intitulé dit « Même stage que le refus du … ».
3. Le copilote sur cette offre : la question d'abord ; « Préparer quand même » ouvre le copilote.
4. Fiche → clic sur le nom de l'entreprise → la page filtrée ; ⌘K « nom d'entreprise » → la page filtrée.
5. Exporter en CSV et l'ouvrir dans Numbers / Excel.
6. Relire la phrase ajoutée à la politique de confidentialité (icônes des employeurs).
