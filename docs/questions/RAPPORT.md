# Entretiens › Questions — rapport (27/10/2026)

Branche `questions`. **Rien n'est appliqué en base, rien n'est déployé, rien n'est fusionné** : Cowork applique la 195,
fusionne et déploie.

## A. L'entretien technique Infosys du 27/10 (fait, en prod)

Importé dans le compte de Ben par `app/scripts/import-interviews.mts` (session du compte, RLS, rejouable) depuis un dossier
d'import construit HORS du dépôt (scratchpad de la session, rien de la source n'est entré dans le dépôt).

- 1 entretien « Entretien technique » (InStep, ~30 min selon Ben, en attente) ; notes = vue d'ensemble + déroulé en 8 étapes
  (ordre de la transcription, heures inconnues) ; « ce que j'en retiens » = ce qui a tenu, à retravailler, à préparer, à ne pas
  surinterpréter.
- 15 questions (14 orales + 1 lecture de code dont le pseudo-code récupéré est le « code fourni »), chacune avec la question
  telle que reconnue, sa précision de lecture, ce que l'échange montre, « À retravailler » (points du récap + 12 « À dire » :
  réponses types rédigées après coup, marquées comme telles ; rien pour la présentation et le skill set) ;
  15 réponses « ce que tu as répondu (reformulé, pas mot pour mot) » en prose, dont 10 avec une citation courte retrouvée mot
  pour mot dans la transcription (n° de fragment).
- Infosys noté « en process ». **Pas rattaché** à la candidature « Summer Intern » (Candidaté le 15/10) : l'import ne rattache
  jamais (règle de la 142) et le Chrome piloté n'avait pas de session Kairo. À faire par Ben : fiche → Candidature → Rattacher.
- Écartés : `recovered-provider-text.json` (consignes et réponses générées par l'assistant, contexte personnel fourni au
  modèle), `rate-limit-evidence-metadata.json` et les erreurs 429 (technique), la table `provider_text` du sqlite, la
  transcription brute (382 fragments : citations courtes seulement), `archive-initiale.html` et `questions.json` (versions
  antérieures du récap relu), le prénom de l'intervieweur et le nom illisible du contact.
- Types vérifiés en prod : IMC, Optiver × 2, Millennium = Test en ligne ; Infosys = Entretien technique.
- Code : l'import lit maintenant `assessment.takeaways` et le langage d'une réponse (`text` = réponse orale en prose).

## B. La banque « Questions » (PR, migration 195 non appliquée)

### Ce qui change

- **Colonne secondaire d'Entretiens** (« sidebar dans la sidebar ») : Mes entretiens · Questions · Préparation, avec leur
  nombre ; dans Questions : Réviser (toutes, à revoir, en cours, maîtrisées), **Ton profil** (les compétences des langages du
  profil candidat, même à 0), autres compétences, sans compétence, type d'épreuve, entreprises. Un clic pose ou retire ce
  filtre et garde les autres ; tout tient dans l'adresse. Sous 1000 px : onglets + « Parcourir les questions » replié.
- **Questions** (`/entretiens/questions`) : chaque exercice d'un test et chaque question posée en entretien, avec
  l'entreprise, le type d'épreuve, son rang (« question 3 sur 15 »), ses compétences, son état et sa dernière révision.
  Recherche sur place (`/`), j / k, Entrée, Échap ; « Récentes » ou « À revoir d'abord ».
- **Fiche d'une question** : énoncé (s'il existe), ta réponse (prose ou code), à retravailler, **réponse modèle** et
  **notes** (enregistrées en quittant le champ), l'état (1 · 2 · 3), les compétences, « Écrire le code » pour une question de
  code (le S'entraîner Python existant), la précédente / la suivante dans la liste filtrée (k / j), Échap revient à la liste.
- **S'entraîner** (`/entretiens/questions/entrainement?…`) : une série de 10 (`?n=`) tirée du filtre en cours — à revoir
  d'abord, puis jamais révisées, puis la révision la plus ancienne ; Espace révèle ma réponse, la réponse modèle et ce qu'il
  reste à retravailler ; 1 · 2 · 3 marquent (une révision datée de plus) ; → passe ; bilan en fin de série.
- **Compétences** : proposées par des règles écrites (`app/src/lib/questions/tags.ts` : mots-clés du titre, du format et de
  la signature, du résumé et de la consigne sauf pour un langage, et le langage déclaré de l'épreuve ; une épreuve
  comportementale propose « Fit / comportemental »). Toujours montrées comme **proposées** (bord pointillé) avec leur raison
  (« mot « useEffect » dans la question ») ; la personne **garde**, **retire** (la proposition ne revient pas ; « remettre »)
  ou **crée** les siennes par leur nom. Vocabulaire : Python, C++, C, Java, JavaScript, TypeScript, SQL, React, Web
  front-end, API / REST, programmation objet, algorithmes, structures de données, analyse de données, systèmes,
  probabilités, calcul mental, estimation, finance et marchés, débogage, lecture de code, fit / comportemental.
- **Type d'épreuve partout dans Entretiens** : étiquette sur chaque rangée, la fiche, chaque question ; la liste des
  entretiens se filtre par type (`?type=`) et se range par date ou par type (`?tri=type`).
- Fiche d'un entretien : une question sans code (orale, QCM) propose « Réviser » (sa fiche dans la banque) au lieu d'ouvrir
  un éditeur Python vide ; une réponse orale s'affiche en prose. ⌘K : « Aller aux Questions ».

### Migration à appliquer : 195

- Fichier : `supabase/migrations/195_interview_questions.sql` — `interview_review` (une ligne par question : état, dernière
  révision, nombre de révisions, réponse modèle, notes), `interview_tag` (compétences posées / retirées, libellé d'une
  compétence créée), `interview_review_mark(exercise, status)` (security invoker : RLS et paywall s'appliquent).
- Par compte : RLS `user_id = (select auth.uid())`, clé étrangère composée (question, compte), politique RESTRICTIVE
  `paywall`, ni anon ni service_role ; 20 000 tags par compte ; la seule fonction fait un `insert … on conflict do update`
  (aucun UPDATE / DELETE nu, pg-safeupdate ne la bloque pas).
- Les compteurs de la colonne et le filtre `?competence=` comptent ensemble les compétences proposées et gardées (chaque
  pastille dit laquelle est proposée) — à confirmer.
- Numéro : main s'arrête à 191 (+ 179 de #92) ; #98 et #99 prennent 192 et 193 en branche → 195.
- Additive, rejouable (appliquée deux fois en local). Retour arrière : `supabase/rollback/195_interview_questions_down.sql`
  (testé : il ne reste ni table, ni fonction, ni politique ; réappliquée ensuite).
- **Sans elle, l'app tourne** : la banque se lit (questions, compétences proposées), le suivi dit « pas encore disponible »
  et l'écriture le dit aussi. Elle peut donc être appliquée avant ou après le déploiement.
- Contrôle après application : `select count(*) from pg_policies where tablename in ('interview_review','interview_tag');`
  → 4.

### Ce que Ben doit tester (après la 195 et le déploiement)

1. Entretiens › Questions : les 15 questions Infosys et celles d'IMC, Optiver, Millennium ; « Ton profil » en tête (les
   langages de Réglages › Profil candidat).
2. Ouvrir une question Infosys (Entrée), marquer « En cours » (2), écrire une réponse modèle, garder une compétence
   proposée, en retirer une, en créer une ; recharger.
3. Choisir « React » dans la colonne, « S'entraîner » : Espace, 1 / 2 / 3, bilan.
4. La question « What is the output of this pseudocode? » : « Écrire le code » ouvre le S'entraîner Python.
5. Mes entretiens : filtrer « Entretien technique », « Par type ». Au téléphone : « Parcourir les questions ».

### Mesures et vérifications

- Tests : 7 tests SQL à deux comptes (`scraper/tests/test_interview_questions_db.py` : RLS, question d'un autre compte
  refusée, visiteur et worker refusés, tags posés / retirés / créés, suppression en cascade, plafond, révision comptée) ;
  paywall (« chaque table d'un compte porte le verrou ») vert ; 4 tests de bout en bout à travers un vrai PostgREST
  (`questions-rest.test.mts` : import oral, lecture de la banque, écritures, l'autre compte ne voit ni n'écrit rien, banque
  lisible sans la 195) ajoutés au job « deux comptes » ; 9 tests de la logique pure (`questions-bank.test.mts`) ; import :
  un test de plus.
- CI rejouée en local sur le dernier commit, rebasé sur main (#92 comprise) : scraper (ruff, 2 884 tests sur une base neuve,
  migrations 001 → 195), deux comptes (50 côté scraper, 11 suites côté app, dont `questions-rest`), app (tsc, eslint,
  1 228 tests, `next build`). La CI GitHub fait foi dès qu'elle tourne.
- Relecture `mp-code-review` (deux sous-agents : standards du dépôt, conformité au brief), tout corrigé sauf ce qui est
  listé en décisions : rayons en dur, rangées qui n'étaient plus annoncées comme des liens, Entrée / Espace volés à un lien
  ou un bouton par les raccourcis, état en `radiogroup` sans flèches (devenu trois boutons pressés), barre de progression
  sans rôle, action qui pouvait lever sur une entrée invalide, langage du profil hors vocabulaire perdu (« Rust » reste),
  bouton « S'entraîner » qui ignorait la recherche, date de l'épreuve absente de la liste, règle « C » trop large (« partie
  c) »), deux définitions de « question de code » (une seule : `hasCode`), nom → compétence calculé deux fois, entreprises
  par `orgNameKey`, index redondant retiré de la 195, colonne absente de la fiche d'un entretien.
- Captures (mode démonstration, données inventées) : `docs/questions/captures/` — liste, fiche, série, Mes entretiens par
  type, 1440 sombre / clair, 390 clair, « Parcourir » au téléphone.
- Chrome (Playwright, build de production, mode démonstration) : 21 vérifications d'interaction (clavier de la liste et de la
  fiche, état, compétences gardées / retirées / créées / remises, réponse modèle, série, filtres, type d'épreuve) vertes ;
  1440 et 390 px, deux thèmes, aucun débordement horizontal ; console propre (hors script Vercel Analytics, absent en local).

### Décisions prises par défaut (à confirmer par Ben)

- **Règles seules**, aucun modèle pour proposer des compétences (le brief le permet) : gratuit, explicable, rien envoyé à
  une IA. Le modèle pourrait venir ensuite par `llm_job` si les règles ne suffisent pas.
- « Ton profil » = les langages de Réglages › Profil candidat (`skills.programming_languages`) ; les lignes « compétences »
  de Mon CV ne sont pas lues.
- Une question jamais révisée est « À revoir ». Marquer = une révision de plus (même en changeant d'avis).
- Une série = 10 questions par défaut (`?n=` jusqu'à 50). La réponse modèle d'une question Infosys reste dans « À
  retravailler » (« À dire ») : le champ « Réponse modèle » est le tien, vide.
- Les questions orales et QCM n'ouvrent plus l'éditeur Python vide depuis la fiche d'un entretien : « Réviser » à la place.
- `entretien comportemental` garde son libellé (« Entretien comportemental ») ; la compétence s'appelle « Fit /
  comportemental ».

### Limites

- Les compétences proposées dépendent des mots du titre et de la consigne : une question sans mot reconnaissable reste
  « Sans compétence » (Zap-N d'Optiver, par exemple) jusqu'à ce que la personne en pose une.
- Le profil candidat n'a que des langages : une compétence non technique ne remonte jamais dans « Ton profil ».
- La politique de confidentialité n'a pas à changer (mêmes données qu'Entretiens, rien de nouveau envoyé à un tiers).

## C. L'espace « Entraînement » (28/10, branche `entrainement`, aucune migration)

Demande de Ben (28/10) : la banque sort d'Entretiens et devient un espace dédié à la préparation des prochains entretiens.

- **Nom : « Entraînement »** (proposé par Ben, gardé) : il dit ce qu'on y fait — retravailler les questions tombées et préparer
  les suivantes — sans doublonner « Préparation », qui devient une de ses deux sections. « Révisions » faisait scolaire,
  « Préparation » aurait recouvert la section du même nom.
- **Sidebar** : une ligne, « Entraînement » (icône à trois barres montantes, `level`), juste sous Entretiens.
- **Contenu** :
  - **Questions** (`/entrainement`), rangées **par topic** par défaut : chaque question une fois, sous sa compétence
    principale. Les topics du profil passent en tête (marque « ton profil »), « S'entraîner » sur chaque topic. On peut
    aussi ranger par « Récentes » et « À revoir d'abord ».
  - **Colonne** : Questions · Préparation, puis Ton profil · Autres topics · Type d'épreuve · Entreprises · État, avec leurs
    nombres.
  - **Fiche** : `/entrainement/questions/<id>`. **Série** : `/entrainement/serie`.
- **Préparation par entreprise → dans l'Entraînement** (`/entrainement/preparation/…`) : elle sert à préparer le PROCHAIN
  entretien (ce qu'on sait des tours de chaque entreprise, ton plan), comme la banque. Entretiens reste l'historique de ce
  qui s'est passé.
- **Entretiens** n'héberge plus la banque :
  - sa colonne garde « Mes entretiens » et un lien « Questions → » vers l'espace. Sur la fiche d'un entretien, ce lien est
    filtré sur l'entreprise (« Questions · Infosys »).
  - la fiche d'un entretien a « S'entraîner sur ces N questions » (série tirée de cet entretien seul, `?entretien=<id>`).
  - « Réviser » ouvre la fiche de la question dans l'espace, filtrée sur l'entretien.
- **Anciennes adresses** en redirection permanente (308), filtres gardés :
  - `/entretiens/questions` → `/entrainement` ;
  - `/entretiens/questions/<id>` → `/entrainement/questions/<id>` ;
  - `/entretiens/questions/entrainement` → `/entrainement/serie` ;
  - `/entretiens/preparation/…` → `/entrainement/preparation/…`.

  Les À faire et les suggestions de Leviers déjà en base qui pointent vers l'ancienne Préparation y arrivent donc toujours.
  Les nouveaux sont écrits avec la nouvelle adresse.
- **Sidebar, diff minimal** (sessions parallèles sur la refonte) : une ligne dans `sidebar.tsx`, un mot dans
  `GLOBAL_PATHS` (`topbar.tsx`), une entrée ⌘K (« Aller à l'Entraînement »).
- **Vérifications** : 28 interactions dans Chrome (Playwright), dont les redirections, la sidebar active, le lien et la série
  depuis la fiche d'un entretien, le rangement par topic. Captures : `docs/questions/captures/entrainement-*`.

## Comment c'est construit

Base : `supabase/migrations/195_interview_questions.sql`. Logique pure : `app/src/lib/questions/` (`tags`, `bank`, `model`) ;
données : `db.ts` ; actions : `actions.ts` ; démonstration : `demo.ts`. Écrans : `app/src/components/questions/`, routes
`app/src/app/(shell)/entretiens/questions/`, styles `app/src/styles/questions.css`. Design : `DESIGN.md` › Entretiens ›
Questions.
