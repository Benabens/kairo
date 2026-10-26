# Leviers — rapport du 26/10/2026 (branche `leviers`)

Brief de Cowork : une vue « Leviers » — ce qui renforce le dossier de la personne, à côté des candidatures
(compétitions, projet de recherche en labo, préparation des tests en ligne, projets perso, certifications ou cours).
Pour tous les comptes, rien de codé pour Ben.

## Ce qui change

- **Migration `185_levier.sql`** (à appliquer par Cowork AVANT le déploiement de l'app ; retour arrière
  `supabase/rollback/185_levier_down.sql` ; 179 et 180 sont pris par les branches `cv-jury` et `recherche`). Table `public.levier` par compte : type, titre, état (pas commencé · en
  cours · fait · abandonné), prochaine échéance (jour + quoi), un lien Kairo au plus (l'offre que le levier EST, ou
  l'entretien qu'il prépare), lien externe, note, « sert pour » (noms d'entreprises, candidatures du compte), clé de la
  suggestion d'origine. RLS `(select auth.uid())`, verrou RESTRICTIF du paywall posé dans la migration, 200 leviers par
  compte. Additive, rejouable. L'app écrit par upsert (comme les échéances) : les déclencheurs comparent à la ligne déjà
  là — une candidature supprimée ou une offre fermée depuis ne bloquent pas une modification, le plafond ne compte que
  les ajouts (trouvé par la relecture, couvert par 4 tests qui rejouent l'upsert de PostgREST). **Sans elle** : la page dit « Les leviers arrivent bientôt », l'agenda et la fiche ne
  changent pas.
- **Page `/leviers`** (sidebar, entre Entretiens et Mon CV ; ⌘K « Aller aux Leviers » ; topbar « Tous les espaces /
  Leviers ») : groupes En cours · Pas commencés · Faits · Abandonnés (les deux derniers repliés à l'arrivée), triés par
  prochaine échéance ; ajout en ligne au-dessus de la liste (type + titre), suppression avec « Annuler » ; chaque champ
  s'édite en place au double-clic.
- **Agenda** : la prochaine échéance d'un levier pas commencé ou en cours passe dans Échéances et dans Aujourd'hui
  (blocs Échéances et Agenda), par la même fonction que les autres (`agendaEntries`), lue là où elle vit — jamais
  recopiée dans `echeance` (comme les dates limites du catalogue et les rappels du Réseau, docs/adr/0001). Une ligne de
  levier mène à sa page (`/leviers?levier=…`, déplié et signalé), dit « Levier » à droite, part dans la liste pour un
  agent IA et le .ics (« Compétition : Rendre le round 2 — IMC Prosperity »).
- **Fiche d'une offre** : un hackathon porte « Ajouter à mes leviers » (un clic : son titre, son annonce, pas commencé,
  sans date) ; déjà ajouté → « Dans tes leviers ». Une bourse, une conférence, un programme de recherche, un stage :
  rien — ce sont des candidatures, qu'un levier peut viser par « Lié à ».
- **Préparation** : dans les détails d'un levier, chaque entreprise du « sert pour » qui a une fiche dans Entretiens ›
  Préparation (catalogue du dépôt, nom ou alias exact) y mène (« Optiver », « IMC »…).
- **Suggestions** (`app/src/lib/leviers/suggestions.ts`) : IMC Prosperity, puzzles de Jane Street, compétitions Kaggle,
  ICPC, Project Euler, Zetamac, Figgie — chacune avec sa page officielle, relue le 26/10, une phrase tirée de cette page,
  **aucune date** (un test vérifie qu'aucune n'est écrite). Une suggestion ajoutée ne revient pas (clé unique par compte
  en base). Écartée : Codeforces (page officielle illisible par le relecteur, rien n'est affirmé sans l'avoir lue).

## L'existant, vérifié avant d'écrire (rien n'est dupliqué)

| Chantier voisin | État constaté | Ce que la vue Leviers en fait |
|---|---|---|
| Entretiens + Préparation (`kairo-entretiens`, `entretiens-prep`) | fusionnés dans main (142, 143) | « Lié à » pointe un entretien de la page Entretiens (clé composée `(interview_id, user_id)` : même compte garanti par la base) ; « Ouvrir » mène à `/entretiens/<id>`. La préparation par entreprise (tours, exercices) reste dans Entretiens › Préparation : un levier y mène par les entreprises de son « sert pour » (`prepLinks`), sans rien recopier. |
| Échéances (`kairo-agenda`) | fusionné (160, 161) | Aucune ligne écrite dans `echeance` ; la prochaine échéance du levier est une source de plus de `agendaEntries`, à côté des échéances, des dates limites du catalogue et des rappels du Réseau. Pas de second agenda. ADR 0001 amendée en ce sens. |
| Espace Programmes (`constants.ts`) | kinds `hackathon`, `excellence_program`, `scholarship`, `conference`, `api_credits` | Seul `hackathon` est un levier (une compétition) ; les autres sont des candidatures. « Lié à » propose les offres suivies de l'espace Programmes. |
| Session `recherche` (`kairo-recherche`, branche locale `recherche`, commit 6e7d3abe de 13:04 avec sa migration **180**) | ajoute le kind `research_program` (registre de programmes d'été), glossaire « Programme de recherche » | Un programme de recherche est une offre à laquelle on candidate : pas de bouton « levier » sur sa fiche ; un levier « projet de recherche » s'y lie par « Lié à » quand l'offre est suivie (programmes de l'espace Programmes). Numéro de migration pris en conséquence : 185. Rien de leur worktree n'a été touché. |
| Entreprises / historique | une entreprise = un nom (+ alias explicites) | « Sert pour » garde des noms, sans doublon de casse ni d'accent ; aucune table d'entreprises créée. Le « lien vers une entreprise » du brief est ce « sert pour ». |

Écart existant, non traité ici : l'export de compte (141) ne contient ni les échéances (160) ni les leviers (185).

## Décisions prises, à confirmer par Ben

1. **Agenda : « leviers en cours » lu comme « ni faits ni abandonnés »** — l'échéance d'un levier *pas commencé*
   (l'inscription d'une compétition) y est aussi : c'est la date qu'on ne doit pas rater. Une ligne à changer
   (`isOpen`, `lib/leviers/levier.ts`) si Ben veut « en cours » seulement.
2. **Un simple clic de souris n'édite pas** (le double-clic, le crayon du survol, Entrée / Espace / F2 et le toucher,
   si) : lecture du brief « éditable au double-clic ».
3. Faits et Abandonnés **repliés à l'arrivée** ; « À ajouter en un clic » replié dès qu'il y a un levier.
4. Un seul lien Kairo par levier (l'offre OU l'entretien) ; 20 entreprises et 20 candidatures au plus dans « sert
   pour » ; 200 leviers par compte.
5. Le bouton de la fiche ne recopie **aucune date** de l'offre (sa date limite reste celle de l'annonce, déjà dans
   l'agenda si l'offre est suivie).

## Accessibilité (skill `accessibility-review`, appliquée à la conception)

| Élément | Tabulation | Entrée / Espace | F2 | Échap | Lecteur d'écran |
|---|---|---|---|---|---|
| Chevron d'une rangée | oui | déplie / replie | — | — | « Détails : <titre> », `aria-expanded`, `aria-controls` |
| Valeur éditable | oui | ouvre l'éditeur (clic sans pointeur, `detail === 0`) | ouvre | — | « Titre : … », aide « Double-clic, Entrée ou F2 pour modifier » (`aria-describedby`) |
| Éditeur (texte, liste, date) | focus posé | Entrée enregistre (⌘ / Ctrl + Entrée pour la note) | — | annule, focus rendu à la valeur | champ nommé ; erreur dite sous le champ (`role="alert"`, `aria-invalid`) |
| Groupe Fait / Abandonné | oui | replie / déplie | — | — | bouton dans le `h2`, `aria-expanded` |
| Supprimer | oui | supprime, focus à la rangée voisine (sinon au titre), toast « Annuler » | — | — | — |

Contrastes : valeurs vides en `ink-3` (≥ 4,5 sur panneau, carte et survol), `ink-4` seulement sur le fond de page
(aide sous l'en-tête) ; état = point + mot (jamais la couleur seule) ; tons d'échéance `--warn` / `--danger` déjà mesurés
par la refonte. Cibles ≥ 44 px au tactile (`pointer: coarse`). Mouvement réduit : le signal d'arrivée devient un fond fixe.

## Mesures et vérifications

- SQL : `scraper/tests/test_levier_db.py` (17 tests à deux comptes : RLS, visiteur et worker refusés, formes, offre
  réservée non liable, entretien d'un autre compte refusé, un seul lien, candidatures d'un autre compte refusées,
  upsert de l'app au plafond / avec une candidature supprimée / une offre fermée / sur le levier d'un autre, suggestion
  unique, plafond, paywall, rejouable + retour arrière) ; bout en bout `app/src/lib/__tests__/leviers-rest.test.mts` (vrai PostgREST,
  deux comptes, l'upsert de supabase-js au plafond et après une candidature supprimée, ajouté au job « Bout en bout ») ; `test_paywall_db.py` et `test_safeupdate_db.py`
  verts avec la 185.
- App : `src/lib/__tests__/leviers.test.mts` (16 tests : groupes et ordre, tons, validation, ligne écrite, depuis une
  offre, suggestions sans date, choix, Préparation, agenda / Aujourd'hui / Markdown / .ics, agenda sans leviers) ; suite complète
  1 139 / 1 139, `tsc`, `eslint` propres.
- Écran (mode démo, Playwright 1440 et 390, sombre et clair) : simple clic n'ouvre rien, double-clic ouvre, Échap rend
  le focus, Entrée enregistre, F2 ouvre l'état, ajout → levier déplié et focalisé, suppression → toast → « Annuler »
  le rend, suggestion ajoutée disparaît ; Aujourd'hui et Échéances montrent les échéances des leviers ; la fiche d'un
  hackathon propose l'ajout, celle d'un stage non. Aucune erreur de console. Captures : `docs/leviers/captures/`.

## Relecture (`mp-code-review`, deux axes, avant la PR)

Corrigé : l'upsert de l'app déclenchait les BEFORE INSERT (plafond et liens rejoués à chaque modification : un levier
devenait inmodifiable après la suppression d'une candidature « sert pour » ou au 200ᵉ levier) ; numéro de migration en
conflit avec `recherche` (180 → 185) ; `research_program` retiré du bouton de la fiche (c'est une candidature) ;
Préparation reliée par le « sert pour » ; ADR 0001 et règle « Échéances » de CLAUDE.md mises à jour (une source de
plus lue là où elle vit) ; lien de fiche par `offerHref` ; doublons retirés (brouillon vide `newDraft`, écriture
d'ajout partagée dans le store, éditeur « Lié à » par `SelectEditor`, `isDay`, crayon par `Icon`).
Gardé, en connaissance : les branches `origin === "levier"` dans l'agenda (un descripteur par origine serait une
refonte de l'agenda existant, hors périmètre) ; le point « en cours » teinté `--st-applied` (précédent :
`.k-autre` des Échéances) ; les compteurs de l'en-tête (mêmes que la page Échéances, aucun chiffre décoratif).

## Ce que Ben doit tester (après la 185 et le déploiement)

1. Ajouter un levier, lui donner une échéance dans 2 jours → il est dans Aujourd'hui (Échéances, Agenda) et Échéances.
2. Ouvrir la fiche d'un hackathon de l'espace Programmes → « Ajouter à mes leviers », puis « Dans tes leviers ».
3. Double-cliquer chaque champ ; au clavier : Tab jusqu'à une valeur, Entrée, taper, Entrée.

Observé en passant, non corrigé (hors périmètre) : sur `/echeances`, la topbar dit « Stages / Aujourd'hui » (la route
manque à sa table des noms, `components/shell/topbar.tsx`).
