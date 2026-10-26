# Leviers — rapport du 26/10/2026 (branche `leviers`)

Brief de Cowork : une vue « Leviers » — ce qui renforce le dossier de la personne, à côté des candidatures
(compétitions, projet de recherche en labo, préparation des tests en ligne, projets perso, certifications ou cours).
Pour tous les comptes, rien de codé pour Ben.

## Ce qui change

- **Migration `180_levier.sql`** (à appliquer par Cowork AVANT le déploiement de l'app ; retour arrière
  `supabase/rollback/180_levier_down.sql`). Table `public.levier` par compte : type, titre, état (pas commencé · en
  cours · fait · abandonné), prochaine échéance (jour + quoi), un lien Kairo au plus (l'offre que le levier EST, ou
  l'entretien qu'il prépare), lien externe, note, « sert pour » (noms d'entreprises, candidatures du compte), clé de la
  suggestion d'origine. RLS `(select auth.uid())`, verrou RESTRICTIF du paywall posé dans la migration, 200 leviers par
  compte. Additive, rejouable. **Sans elle** : la page dit « Les leviers arrivent bientôt », l'agenda et la fiche ne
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
- **Fiche d'une offre** : un hackathon (et, dès que la session `recherche` l'aura, un `research_program`) porte
  « Ajouter à mes leviers » (un clic : son titre, son annonce, pas commencé, sans date) ; déjà ajouté → « Dans tes
  leviers ». Une bourse, une conférence, un stage : rien.
- **Suggestions** (`app/src/lib/leviers/suggestions.ts`) : IMC Prosperity, puzzles de Jane Street, compétitions Kaggle,
  ICPC, Project Euler, Zetamac, Figgie — chacune avec sa page officielle, relue le 26/10, une phrase tirée de cette page,
  **aucune date** (un test vérifie qu'aucune n'est écrite). Une suggestion ajoutée ne revient pas (clé unique par compte
  en base). Écartée : Codeforces (page officielle illisible par le relecteur, rien n'est affirmé sans l'avoir lue).

## L'existant, vérifié avant d'écrire (rien n'est dupliqué)

| Chantier voisin | État constaté | Ce que la vue Leviers en fait |
|---|---|---|
| Entretiens + Préparation (`kairo-entretiens`, `entretiens-prep`) | fusionnés dans main (142, 143) | « Lié à » pointe un entretien de la page Entretiens (clé composée `(interview_id, user_id)` : même compte garanti par la base) ; « Ouvrir » mène à `/entretiens/<id>`. La préparation par entreprise (tours, exercices) reste dans Entretiens › Préparation : un levier « préparation de test » ne la recopie pas. |
| Échéances (`kairo-agenda`) | fusionné (160, 161) | Aucune ligne écrite dans `echeance` ; la prochaine échéance du levier est une 5ᵉ source de `agendaEntries`, à côté des échéances, des dates limites du catalogue et des rappels du Réseau. Pas de second agenda. |
| Espace Programmes (`constants.ts`) | kinds `hackathon`, `excellence_program`, `scholarship`, `conference`, `api_credits` | Seul `hackathon` est un levier (une compétition) ; les autres sont des candidatures. « Lié à » propose les offres suivies de l'espace Programmes. |
| Session `recherche` (`kairo-recherche`, rien de commité au 26/10) | ajoute le kind `research_program` (registre de programmes d'été), glossaire « Programme de recherche » | `levierKindOfOffer("research_program") = "research"` : le bouton de la fiche marchera dès que le kind existera, sans retouche. Leur « programme de recherche » (une offre) ≠ le type de levier « projet de recherche » (ce que la personne fait) : les deux se lient, ils ne se confondent pas. Rien de leur worktree n'a été touché. |
| Entreprises / historique | une entreprise = un nom (+ alias explicites) | « Sert pour » garde des noms, sans doublon de casse ni d'accent ; aucune table d'entreprises créée. Le « lien vers une entreprise » du brief est ce « sert pour ». |

Écart existant, non traité ici : l'export de compte (141) ne contient ni les échéances (160) ni les leviers (180).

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

- SQL : `scraper/tests/test_levier_db.py` (13 tests à deux comptes : RLS, visiteur et worker refusés, formes, offre
  réservée non liable, entretien d'un autre compte refusé, un seul lien, candidatures d'un autre compte refusées,
  suggestion unique, plafond, paywall, rejouable + retour arrière) ; `test_paywall_db.py` et `test_safeupdate_db.py`
  verts avec la 180.
- App : `src/lib/__tests__/leviers.test.mts` (15 tests : groupes et ordre, tons, validation, ligne écrite, depuis une
  offre, suggestions sans date, choix, agenda / Aujourd'hui / Markdown / .ics, agenda sans leviers) ; suite complète
  1 139 / 1 139, `tsc`, `eslint` propres.
- Écran (mode démo, Playwright 1440 et 390, sombre et clair) : simple clic n'ouvre rien, double-clic ouvre, Échap rend
  le focus, Entrée enregistre, F2 ouvre l'état, ajout → levier déplié et focalisé, suppression → toast → « Annuler »
  le rend, suggestion ajoutée disparaît ; Aujourd'hui et Échéances montrent les échéances des leviers ; la fiche d'un
  hackathon propose l'ajout, celle d'un stage non. Aucune erreur de console. Captures : `docs/leviers/captures/`.

## Ce que Ben doit tester (après la 180 et le déploiement)

1. Ajouter un levier, lui donner une échéance dans 2 jours → il est dans Aujourd'hui (Échéances, Agenda) et Échéances.
2. Ouvrir la fiche d'un hackathon de l'espace Programmes → « Ajouter à mes leviers », puis « Dans tes leviers ».
3. Double-cliquer chaque champ ; au clavier : Tab jusqu'à une valeur, Entrée, taper, Entrée.

Observé en passant, non corrigé (hors périmètre) : sur `/echeances`, la topbar dit « Stages / Aujourd'hui » (la route
manque à sa table des noms, `components/shell/topbar.tsx`).
