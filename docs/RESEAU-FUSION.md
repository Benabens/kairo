# Réseau — fusion de Trame dans Kairo (28/09/2026)

Brief : `docs/prompts/PROMPT-FUSION-TRAME.md` (Cowork, décision de Ben). Branche `reseau`
(worktree `../kairo-reseau`). Trame disparaît comme app ; ses deux fonctions utiles — **Capture**
et **Contacts** (avec groupes) — deviennent l'espace **Réseau** de Kairo, dans le design system
de Kairo, et Kairo relie le réseau aux offres.

## 1. Ce qui est livré

### Espace Réseau (`/reseau`, sidebar au niveau d'Aujourd'hui / Inbox / Pipeline)
- **Liste des contacts** : recherche sans accents (nom, descripteur, poste, organisations, tags,
  lieu de rencontre, résumé), filtres **groupe** / **organisation** / **tag**, tri **échange le plus
  récent** / **à réchauffer d'abord** / nom ; `j`/`k`/`↵`, `/` (recherche), `n` (noter une
  rencontre) ; liens profonds `?c=<slug>` (fiche), `?tri=cold`, `?groupe=<id>`.
- **Groupes éditables** (tables de la 021, déjà appliquée) : créer (chip « Nouveau groupe »,
  ou depuis la fiche, le contact y entre aussitôt), renommer (clic sur le nom), supprimer en deux
  temps (le groupe, jamais ses contacts), ajouter / retirer des membres (sélecteur à cases).
- **Fiche contact** (même cadre que la fiche d'offre) : organisations **actuelles ET passées**
  avec le type de lien (puce éditable) et la citation qui le justifie, **offres ouvertes chez ses
  organisations**, faits « à garder en tête », interactions (timeline, ajout daté), rappels
  (poser, fait, demain), personnes liées ; méta : jours depuis le dernier échange (fraîcheur),
  rencontre, cadence (aucune par défaut — décision de Ben), coordonnées, groupes, tags ; édition
  de l'identité ; menu Contacter (WhatsApp, SMS, appel, e-mail, LinkedIn).
- **Capture** (« Noter une rencontre ») : bouton du Réseau, **⌘K**, touche `n`, bouton de la
  fiche (« Capture sur ce contact »), et page **`/capture`** hors shell pour le téléphone
  (pas de bootstrap des 15 000 offres : prête tout de suite ; `?text=` prérempli ;
  `share_target` et raccourci PWA « Noter une rencontre » dans `manifest.ts`). Contact existant
  reconnu → « Ajouter à la fiche ». Rien n'est écrit avant la validation.
- **Aujourd'hui** : bloc « Réseau » dédié dans la colonne droite (rappels en retard / du jour / de
  la semaine, stockés + dérivés : anniversaire ≤ 14 j, cadence dépassée) — séparé de « Ce qui
  t'attend » (candidatures seulement) : rien n'est dupliqué. Bandeau « **N signaux bien notés
  (70+) où tu as un contact** → » vers l'Inbox filtrée.
- **Inbox** : filtre « Avec un contact » (`/inbox?reseau=1`).
- **⌘K** : « Aller au Réseau », « Noter une rencontre », groupe « Contacts ».

### Liens réseau ↔ offres, plus riches
- `person_organization.relation_kind` : **current** (y travaille / y étudie), **past** (y a
  travaillé, `end_date`), **intern** (stage, période), **knows_someone** (connaît quelqu'un
  là-bas) + `evidence` (citation de la note) — migration **023**.
- La Capture type chaque organisation **avec une citation exacte de la note** ; citation
  introuvable → type « À préciser », l'enregistrement est bloqué tant que Ben ne l'a pas choisi
  (jamais deviné).
- `trame_contacts_for_opportunity_v2` : tous les types ; la fiche d'offre dit
  « **Paul — y a fait son stage (2025), rencontré·e au forum EPFL** » et un clic ouvre la fiche
  du contact dans Kairo (plus de lien sortant vers Trame). Repli automatique sur la v1 tant que
  la 023 n'est pas appliquée.
- `trame_network_opportunities()` : offres ouvertes (non écartées, échéance non passée) chez les
  organisations du réseau → compteur d'Aujourd'hui, filtre Inbox, « Offres ouvertes » de la fiche.
- Rapprochement entreprise ↔ organisation : **alias explicites seulement** (règle du pont, en SQL),
  via « Lier « X » à une organisation » dans la fiche d'offre (libellé sans « Trame »).

### Changements de poste (sans scraper LinkedIn)
- Coller un profil ou une notification (« X a commencé un nouveau poste chez Y ») dans la Capture
  → **proposition** : nouveau lien *actuel* (citation), ancien poste en entreprise proposé
  *terminé* (fin = début du nouveau poste, sinon aujourd'hui, « déduit : nouveau poste chez Y »,
  décochable), poste de la fiche mis à jour. **Validé par Ben, jamais automatique.** Une info lue
  ailleurs ne bouge pas le « dernier échange » (case « C'était un échange avec la personne »).
- Les notifications LinkedIn courtes sont lues **sans LLM** (`lib/reseau/job-change.ts`, FR/EN).
- **Point d'entrée phase 2 (Gmail, non branché)** : `extractionFromNotice(parseJobChangeNotice(corps), contacts)`
  produit le même brouillon que la Capture ; le futur lecteur d'e-mails LinkedIn le déposera dans
  la même validation.

### IA de la Capture — exception documentée
Gemini appelé **en direct** par `POST /api/reseau/extract` (`LLM_BASE_URL` / `LLM_MODEL` /
`LLM_API_KEY`, mêmes valeurs que Trame), `maxDuration = 60`, budget 50 s avec modèle de repli sur surcharge (`LLM_MODEL_FALLBACK`), route réservée au
propriétaire. `LLM_API_KEY` en liste blanche **sensible** de `deploy.sh`, jamais committée.
Détail : `docs/LLM-ROUTING.md` § « Exception documentée ». Le reste de l'IA Kairo est inchangé.

## 2. Base de données

| Migration | État | Contenu |
|---|---|---|
| 021 `trame_groups` | **déjà appliquée** en prod (trouvée dans l'historique) ; fichier versionné tel quel dans la branche | `person_group`, `person_group_member`, RLS owner |
| 023 `reseau_relations` | **appliquée par Cowork le 28/09** (vérifiée avec le JWT de Ben : 23 offres Société Générale ouvertes liées au « Trader croisé au ski », dont 8 notées 70+ ; v1 = v2 sur le lien actuel) | `relation_kind` / `evidence` / `updated_at` ; v1 + `trame_organizations` restreints aux postes actuels ; `..._v2` ; `trame_network_opportunities()` |

Choix pour la 021 : **gardée telle quelle en 021** (elle est appliquée ; la reprendre dans la 023
n'aurait rien apporté). Additive, idempotente (ré-application vérifiée), testée sur le Postgres
embarqué : `scraper/tests/test_reseau_db.py` (9 tests) + pont existant (16) = 25 verts.
Coût mesuré en prod de la requête interne de `trame_network_opportunities` : ~48 ms à chaud
(clé calculée par entreprise distincte, ~6 300).

Aucune donnée de Ben modifiée par le code livré hors de ses gestes ; aucun seed ; les 2 contacts
réels (« Maire de Bougy-Villars », « Trader croisé au ski ») s'affichent tels quels.

## 3. Vérifications

- **Tests** : 30 tests unitaires Réseau (`app/src/lib/__tests__/reseau.test.mts` : dates, liens,
  rappels dérivés, liste, réseau ↔ offres, citations, lecture tolérante du LLM, plan de changements,
  brouillon, notifications LinkedIn, téléphone) ; `npm test` 63/63 ; 9 tests SQL ; tsc / eslint / build verts.
- **Revue de code indépendante** (agent de relecture, diff complet) : 12 défauts réels, tous corrigés
  (commit « les 12 défauts de la revue corrigés ») — les plus graves : Capture non atomique (un
  réessai dupliquait le contact → désormais tout-ou-rien par journal d'annulation + réessai du
  décalage d'horloge), un stage passé chez l'employeur actuel écrasait le poste actuel, numéros à
  indicatif hors CH/FR/GB/DE/IT/US corrompus en +41, deux fenêtres pouvaient s'empiler (inert /
  focus), RPC des liens tronquable à 1 000 lignes (lue page par page).
- **Gemini réel** : saturé par vagues le 28/09 (503 « high demand » sur `gemini-flash-latest` et
  parfois `-lite`) → rotation des modèles avec recul dans 50 s ; extraction réussie en 38 s au
  pire moment, juste (liens typés et cités, fait, événement daté + rappel).
- **Rendu (Playwright, Chrome, 1440 et 390)**, mode démo + vraies données en lecture : liste,
  fiche, fiche basse, groupe, Capture (saisie, validation, changement de poste), Aujourd'hui,
  Inbox filtrée, bloc réseau de la fiche d'offre, `/capture` → **0 texte < 11 px, 0 débordement
  horizontal, 0 erreur console, 0 contraste < 4,5:1** hors séparateurs décoratifs « · » « / »
  (exemptés par DESIGN.md). Captures : `docs/reseau-2026-09/` (démo = données fictives ; la fiche
  réelle n'est pas versionnée : elle montre le numéro d'un tiers).
- Défauts trouvés et corrigés pendant la passe : « Y travaille » pour une école (→ « Y étudie »),
  doublon puce + sélecteur, nom écrasé à 390 px, fiche contact qui commençait par la méta au
  téléphone, deux contrastes à 4,41 / 4,33, champs vides en capture sur contact existant.

## 4. Livraison

Rebasée sur `main` (CGV du 28/09), fusionnée en avance rapide (`main` = `c6dc30c`), déployée par
`./deploy.sh` depuis un worktree propre : https://app-liart-one-13.vercel.app. Vérifié : `/`,
`/inbox`, `/pipeline`, `/reglages`, `/reseau`, `/reseau?c=…`, `/capture`, `/inbox?reseau=1`,
`POST /api/scan` et `POST /api/reseau/extract` → 307 /login sans session ; `/login` 200 ; manifeste
servi avec le raccourci « Noter une rencontre » et `share_target` ; `LLM_BASE_URL` / `LLM_MODEL` /
`LLM_API_KEY` présentes en production, service-role et bypass dev absents. `LLM_MODEL_FALLBACK`
n'est pas posée : le défaut `gemini-flash-lite-latest` s'applique.

## 5. Ce que Ben doit tester (connecté)

1. **Réseau** → les 2 contacts ; ouvrir « Trader croisé au ski » : Société Générale « Y travaille ».
2. **Noter une rencontre** avec une vraie note (nom, entreprise, stage passé, date d'examen) :
   vérifier la fiche proposée, les types de lien et leurs citations, puis « Créer la fiche ».
3. **Changement de poste** : sur un contact NOMMÉ (celui de l'étape 2), coller
   « Prénom Nom a commencé un nouveau poste chez X » → « Fiche existante », nouveau lien cité,
   ancien poste proposé terminé (décochable). Relire avant « Ajouter à la fiche ».
4. **Groupes** : créer « Finance », y ajouter les deux contacts, renommer, supprimer.
5. **Fiche d'offre Société Générale** (⌘K « societe generale ») : bloc « Ton réseau ici »,
   clic sur le contact → sa fiche.
6. **Aujourd'hui** : bloc Réseau ; si un signal 70+ chez SocGen existe, le bandeau et l'Inbox filtrée.
7. **Téléphone** : ajouter Kairo à l'écran d'accueil, appui long → « Noter une rencontre ».

## 6. Fin de Trame — FAITE le 28/09 (feu vert de Ben)

- `trame-nine.vercel.app` : redirection **permanente (308)** dans `app/vercel.json` du projet
  Vercel de Trame — `/capture` → `https://app-liart-one-13.vercel.app/capture` (requête conservée,
  `?text=` compris), toutes les autres routes → `/reseau`. Vérifié au `curl -I` sur `/`,
  `/contacts`, `/contacts/<slug>`, `/login`, `/capture`, `/capture?text=…`, `/api/capture`.
- Dépôt `Benabens/trame` : README « fusionné dans Kairo » (racine + `app/`), poussé, puis
  **archivé** (`gh repo archive`, lecture seule).
- Kairo : `NEXT_PUBLIC_TRAME_URL` retirée (local, Vercel — `deploy.sh` la met dans les variables
  interdites et l'a retirée de production ; absente de preview / development), `trameContactUrl()`
  supprimé, plus aucun lien sortant vers Trame.
- Ancien projet Supabase de Trame `ncuuwktwslvbleplulhd` : **conservé, remis en pause** (il était
  actif depuis le réveil du 26/09 ; plus rien ne l'utilise). Se restaure par l'API si besoin.

## 6 bis. Capture = entrée de sidebar (décision de Ben, 28/09)

- `/capture` est une page du shell (sidebar « Capture », icône Lucide `square-pen`) : la note en
  vrac à gauche, **« Dernières captures »** à droite (interactions posées par la Capture : nouveau
  contact, fiche complétée, info ajoutée, changement de poste), chaque ligne ouvrant la fiche.
- Raccourcis : **`n` partout** (hors saisie / fenêtre / palette), ⌘K « Noter une rencontre » et
  « Aller à la Capture » ; « Capture sur ce contact » ouvre la page préremplie (`?text=`). La
  fenêtre modale de capture a disparu (une seule surface).
- **Au téléphone, `/capture` sert la page légère hors shell** (réécriture selon l'appareil,
  `next.config.ts` → `/capture/rapide`) : même adresse pour le raccourci PWA, le partage et la
  redirection de Trame, sans le bootstrap des 15 000 offres.

## 7. Limites connues

- En **bypass dev local** (service-role, pas de session), les RPC filtrent sur `auth.uid()` :
  le bloc réseau des offres et les « offres ouvertes » sont vides en local (normal) ; ils
  fonctionnent avec une vraie session (prod).
- `/capture` sans session → /login, puis retour sur `/` (le middleware ne conserve pas `next`).
- Pas de suppression de contact dans l'UI (non demandée ; les données de Ben ne sont jamais effacées).
