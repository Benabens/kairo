# Entretiens — rapport (19/10/2026)

Branche `entretiens`. **Rien n'est appliqué en base, rien n'est déployé, rien n'est fusionné** : Cowork applique la 142,
fusionne et déploie.

## Ce qui change

- **Page « Entretiens »** (sidebar, ⌘K « Aller aux Entretiens ») : tes entretiens et tests passés, du plus récent au
  plus ancien, par année — entreprise, poste (le tien, sinon celui de la candidature rattachée), type, plateforme,
  langage, durée, nombre d'exercices, résultat, tes notes, date. **Ajouter un entretien** ouvre le formulaire en tête
  de liste (jamais une modale).
- **Fiche d'un entretien** (`/entretiens/<id>`) : exercices dépliables (signature, consigne, code fourni, règles,
  pièges, à retravailler, question orale, **captures**, **mes réponses**), ressources (liens), notes, ce que j'en
  retiens ; à droite les propriétés, le résultat modifiable sur place, la candidature rattachée (ouvre sa fiche),
  Modifier, Supprimer (en deux temps).
- **S'entraîner** (`/entretiens/<id>/entrainement/<exercice>`) : consigne à gauche, éditeur Python à droite, minuteur
  façon examen (ambre dans les cinq dernières minutes, « Temps écoulé » au-delà), onglet **Mes tests** (chaque fonction
  `test…` est lancée, dans l'ordre ; une assertion fausse dit sa ligne), **Mes essais** (enregistrés dans le compte,
  « Reprendre ce code »). Python tourne dans le navigateur (Pyodide 0.29.5 : Python 3.13, pandas 2.3, numpy 2.2), dans
  un Web Worker chargé seulement sur cette page ; une boucle sans fin est arrêtée à 20 s. « Mes notes et ma réponse »
  restent repliées (« à ouvrir après »), comme en conditions de test. Design de Kairo, rien de la plateforme d'origine.
- **Rattacher à une candidature** (formulaire) : l'étape datée (Test en ligne, Appel de présélection, Entretien
  technique, Dernier tour) s'ajoute à son parcours et la carte passe en **Entretien** — sauf si elle est déjà plus loin
  (offre, refus, sans nouvelles, écartée) : l'étape entre alors dans l'historique sans faire reculer la carte.
- **En process (migration 126)** : un entretien « en attente » chez une entreprise où tu n'es pas encore noté en
  process propose « Me noter en process chez … » (interrupteur visible, allumé) ; l'import le fait aussi
  (`--sans-en-process` pour s'en passer). L'Inbox et le copilote s'en servent déjà.
- **Import d'une base locale** (`app/scripts/import-interviews.mts`) : générique (un dossier, un compte). La clé
  service-role ne sert qu'à ouvrir une **session du compte** ; toutes les écritures passent par elle (RLS, règles du
  bucket). Rejouable : n'ajoute que ce qui manque, ne remplace jamais ce que tu as modifié dans Kairo.

## Migration à appliquer : 142

- Fichier : `supabase/migrations/142_interviews.sql` — six tables (`interview`, `interview_exercise`,
  `interview_answer`, `interview_resource`, `interview_file`, `interview_attempt`), le bucket **privé**
  `interview-files` (5 Mo, JPG / PNG / WebP) et ses trois politiques, plafonds par compte.
- Numéro : main s'arrête à 130 ; les PR ouvertes prennent 131 (#53) et 140-141 (#63, paywall, ouverte pendant ce
  chantier) : 142 est le prochain numéro libre (d'abord écrit 132, renuméroté avant toute application).
- Additive (rien d'existant n'est touché) et rejouable (appliquée deux fois de suite en local).
- Retour arrière : `supabase/rollback/142_interviews_down.sql` (vider d'abord le bucket par l'API Storage ; testé en
  local : il ne reste aucune table, fonction ni politique).
- Sans elle, l'app tourne : la page dit « Les entretiens ne sont pas encore disponibles ». **Appliquer la 142 avant de
  déployer** (sinon la page reste dans cet état, rien ne casse).
- Contrôle après application : `select count(*) from pg_policies where policyname like 'interview%';` → 9 ;
  `select public from storage.buckets where id = 'interview-files';` → `f`.

## Importer la base locale de Ben

Depuis un checkout de cette branche (ou de main après fusion), **après la 142** :

```
cd app
npx tsx scripts/import-interviews.mts \
  --dossier "/Users/abensurbenjamin/.codex/.chatgpt-projects/g-p-6ad253537b7c8191b3511f4f67926537/interview-database" \
  --compte abensur.benjamin@gmail.com --env-file .env.local --essai
```

puis la même commande **sans `--essai`**. L'essai à blanc du 19/10 sur ce dossier : 6 exercices, 9 réponses,
20 captures, 4 liens, aucun écart. L'écriture complète de ces vraies données a été rejouée sur la base LOCALE jetable
(compte de test, puis effacée) : toutes les contraintes passent, empreintes des 20 images conformes, rejeu idempotent.
Le dossier n'est ni copié ni cité dans le dépôt. L'import ne rattache pas l'entretien à une candidature (jamais de
rapprochement deviné) : ensuite, fiche → Candidature → **Rattacher**.

## Ce que Ben doit tester (après la 142 et le déploiement)

1. Entretiens → l'entretien importé : 6 exercices, captures visibles (cliquer : l'image entière, Échap ferme).
2. Rattacher à la candidature de l'entreprise : l'étape « Test en ligne » apparaît dans son parcours, la carte passe
   en Entretien.
3. S'entraîner sur un exercice : « Python se charge… » (quelques secondes la première fois), Commencer le minuteur,
   écrire un test dans Mes tests, Lancer les tests (⌘ Entrée), Enregistrer l'essai, recharger : l'essai est là.
4. Ajouter un entretien à la main, une capture (une image de ton téléphone), un lien ; le supprimer ; la capture a
   disparu de Supabase › Storage › `interview-files`.
5. `curl -sI https://app.kairocareer.app/practice/python-worker.js` montre la CSP du worker (vérifiée en dev).
6. Au téléphone : la liste, la fiche, S'entraîner (une colonne qui défile).

## Mesures et vérifications

- Tests : 16 tests SQL à deux comptes (`scraper/tests/test_interviews_db.py` : RLS, visiteur et worker refusés,
  candidature d'un autre compte refusée, chemins et types des captures, objet sans capture refusé, plafonds, 50 derniers
  essais, clés d'import) · 31 tests de l'app sur les modules purs (plan d'import, saisie, rattachement, minuteur,
  éditeur, captures) dont le harnais Python exécuté par un vrai Python · 3 tests de bout en bout à travers un vrai
  PostgREST (import rejoué, deux comptes, image absente ou dépôt refusé), ajoutés au job CI « deux comptes ». Suite de
  l'app : 817 tests verts ; `tsc`, `eslint`, `next build` verts.
- Chrome (Playwright, 1440 et 390 px, deux thèmes) : aucun débordement horizontal, console propre ; Pyodide chargé en
  ~5 s à froid, 5 à 7 ms par lancement de tests ; boucle sans fin arrêtée à 20 s puis moteur relancé.
- Revue `mp-code-review` (standards et spec, deux sous-agents) : corrigé — une candidature refusée pouvait passer en
  Entretien si l'entretien était daté après le refus (règle `stepAfterLink`, testée) ; le mot « timeline » à l'écran
  (« parcours ») ; un texte de confidentialité inexact ; un message Postgres brut possible ; les notes et le poste de la
  candidature dans la liste ; URL des captures expirées dans S'entraîner ; duplications.
- Audit `prelaunch` : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-19-entretiens.md` — prêt sous conditions, 0 🔴, 2 🟠, 6 🟡.
- **CI GitHub : non exécutée.** Les trois jobs de la PR #64 sont refusés par GitHub avant de démarrer (« recent account
  payments have failed or your spending limit needs to be increased » — facturation du compte, depuis le 19/10 vers
  17 h 45). Rejouée en local à l'identique de `ci.yml`, sur le dernier commit : Scraper (base neuve, toutes les
  migrations dont la 142, ruff, 2 130 tests), transition « plusieurs comptes » (50), bout en bout à travers PostgREST
  (46 côté scraper, 14 + 4 + 3 côté app), App (817 tests, tsc, eslint, next build) — tout vert. Relancer la CI dès que
  la facturation est réglée.

## Décisions prises par défaut (à confirmer par Ben)

- Une offre, un refus, une candidature sans nouvelles ou écartée ne repassent pas en Entretien quand on y rattache un
  entretien (l'étape entre dans l'historique). Le brief dit « passe en interview » sans exception.
- « Me noter en process » est allumé par défaut (formulaire, import) quand le résultat est « en attente ».
- Pyodide 0.29.5 (pandas 2.3) plutôt que 314.0.7 (pandas 3.0) : plus proche des plateformes de test actuelles.
- Les 50 derniers essais d'un exercice sont gardés (dit à l'écran au-delà).
- Le brouillon en cours reste sur l'appareil (localStorage) ; tes tests et tes essais enregistrés vont dans le compte.

## Limites

- **Politique de confidentialité à compléter avant d'ouvrir la page à tous** (🟠 de l'audit) : jsDelivr reçoit l'adresse
  IP du navigateur au chargement de Pyodide ; les entretiens et captures sont une nouvelle catégorie de données. Texte
  proposé dans l'audit ; rien n'est modifié sans Ben.
- Suppression de compte : pas de parcours dans l'app ; les lignes partent avec le compte, pas les images du bucket.
- Éditeur volontairement simple : pas de coloration ni d'autocomplétion (zone de saisie native, rien à charger).
- Seul Python s'exécute ; un entretien noté dans un autre langage n'a pas de « S'entraîner » (c'est dit).
- Les images des captures ne sont pas dans la sauvegarde nocturne (les tables, si).
- L'import lit le format « schema_version 1 » de l'export ; les champs `score`, `timezone`, `cleanup` et les liens par
  exercice ne sont pas repris (tous les liens vont à l'entretien).

## Comment c'est construit

- Base : `supabase/migrations/142_interviews.sql` (en-tête détaillé). Modèle et règles pures : `app/src/lib/interviews/`
  (`model`, `input`, `import`, `import-write`, `link`, `practice`, `editing`, `captures`, `harness`) ; données :
  `db.ts` ; actions serveur : `actions.ts` ; démonstration sans base : `demo.ts` (entretiens inventés).
- Écrans : `app/src/components/interviews/`, routes `app/src/app/(shell)/entretiens/`.
- Moteur Python : `app/public/practice/python-worker.js`, CSP propre dans `app/next.config.ts`.
- Textes : `docs/entretiens/COPY.md` ; design : `DESIGN.md` › Components › Entretiens.
