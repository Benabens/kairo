# Copilote — série de 9 du 13/10 (points 14 à 22)

Branche `copilot-r2`, empilée sur `copilot-q` (qui couvre les points 13, 17 et 20). Source : la
note « Copilote — test réel Millennium (2026-10-13) », section « Série de 9 », et le brief de
Cowork du 13/10. Rien n'est appliqué ni déployé par cette session. Valable pour tous les
comptes : rien n'est écrit pour une personne, une école ou un employeur.

## 1. Point par point

| # | Constat | Cause (prouvée comment) | Ce qui change | Reste |
|---|---|---|---|---|
| 13 | Diversité toujours en refus | — | Fait par `copilot-q` (rubrique « Questions de diversité », refus = un choix, sans réponse → « à toi ») | Compte du propriétaire : son bloc `eeo` de `apply/profile.yaml` est lu tel quel — à lui de le relire |
| 14 | Une offre vue sur LinkedIn / Indeed ouvre l'agrégateur | Le copilote ouvrait l'adresse de l'offre. Mesuré en prod : 24 candidatures du propriétaire sur des offres d'agrégateur ; certaines ont la même annonce au catalogue (`duplicate_of`), d'autres non | Le copilote ouvre le formulaire officiel : la même annonce tenue d'une page carrière (091), sinon l'adresse que la personne choisit parmi les annonces officielles de l'employeur ou colle dans la fiche (« Formulaire officiel », migration 112) — elle passe devant tout, même devant l'adresse d'un premier remplissage. Sans rien d'officiel connu, le bouton n'ouvre plus l'agrégateur : l'offre est suivie et la fiche demande l'adresse. Kairo ne lit jamais un agrégateur | La résolution À LA COLLECTE n'est pas faite (voir § 7) |
| 15 | Bouton muet sans extension, offre en Wishlist quand même | Vrai défaut, pas seulement le rechargement. En prod (lecture seule) : aucun remplissage orphelin depuis midi, le ping passe bien avant le lot. Reproduit par script : le message d'attente restait affiché et cachait le vrai message (un toast fermé dans l'instant où il est créé ne se ferme pas) ; et l'offre était suivie AVANT le ping | Le message remplace l'attente (succès ou erreur, avec son lien) ; l'offre n'est suivie qu'une fois l'extension jointe | — |
| 16 | CV et relevé jamais déposés (9 / 9) | Le plan ne disait « document à déposer » que si le fichier existait sur la machine du worker (jamais vrai pour un compte public), jamais pour un relevé ; l'extension ne connaissait que le fichier choisi à la main dans son panneau | Réglages › Copilote › Documents (CV, relevé de notes ; PDF, 5 Mo ; stockage privé du compte, bucket de la 050, que la migration 113 ouvre au relevé). Le worker lit les NOMS des documents du compte ; l'extension 0.4.0 demande un lien de 60 s, lit le fichier et le pose dans le champ (`Prenom_Nom_CV.pdf`), sans le garder. Un fichier choisi sur l'appareil passe devant | Lettre de motivation : toujours à joindre à la main. Un document déposé pendant un remplissage ouvert : recharger la page du formulaire |
| 17 | Mois d'études devinés | — | Fait par `copilot-q` (`education.start_month`, `graduation_month`) | — |
| 18 | Mentions britanniques et % non convertis | Les options qui ne sont pas des nombres étaient ignorées ; une tranche « 60% - 69% » n'était pas lue | Une mention britannique ou un pourcentage (avec ou sans le signe : des bornes au-delà de 20) ne vient QUE de la table de la personne (`education.gpa_tables` : seuils par mention, points vers 100) — jamais de la proportion. Sans table : « à toi », avec quoi ajouter. Réglages › Profil candidat › Notes | Les échelles de GPA (4.0, 5.0) gardent la règle d'avant : table d'abord, sinon proportion dite et « à vérifier ». À retirer aussi ? Décision de Ben |
| 19 | Palantir : aucune case de langue | Lu dans le formulaire enregistré : la question s'appelle « Language Skill(s) (Check all that apply) », que la règle ne reconnaissait pas | Des cases dont les options SONT des langues reçoivent celles du profil (français, anglais, codes ISO), seulement quand une option les dit sans équivoque. Une question qui demande un niveau (« fluent in »), ou une langue du profil laissée de côté : « à vérifier », avec la raison | Le niveau par langue n'est pas dans le profil |
| 20 | « How did you hear » | — | Fait par `copilot-q` (`application.heard_from`, Réglages › Questions fréquentes) | — |
| 21 | Risque de « No » au sponsoring pour Londres | Le profil candidat seul répondait ; rien ne le rapprochait des « Pays avec visa » déclarés pour le classement | Les « Pays sans visa » / « Pays avec visa » de Réglages (090) répondent là où le profil candidat est muet (réponse « à vérifier », jamais « sûre »), et RETIENNENT une réponse qui les contredit : aucune des deux n'est écrite, la question revient à la personne avec la raison. Questions fermées seulement ; règles seules ; le nom de l'employeur n'est pas lu comme un pays | Un lieu sans pays (« London » seul) : la question reste à la personne |
| 22 | « Only apply to one » : Development choisi seul | Rien dans le profil ne disait la préférence | `role_preference` : des mots ou des expressions, dans l'ordre (liste, ou une ligne « quant > software »). Un seul choix : le premier que la liste sait dire (un mot qui désigne plusieurs options est départagé par les suivants, sinon les options en balance sont proposées). Plusieurs (« one or more » compris) : tout ce qui correspond. Toujours « à vérifier ». Jamais sur une question de fait (études, poste actuel). Réglages › Profil candidat › Questions fréquentes | — |

Hors de ce lot : le point 23 de la note (Palantir, « Prompts » vidéo) n'était pas dans le brief.

## 2. Ce que « pour tous les comptes » veut dire ici

Un compte public règle tout dans Réglages (Profil candidat, Copilote). Le propriétaire tient
son profil candidat dans `apply/profile.yaml` sur son Mac : la rubrique « Profil candidat » ne
lui est pas montrée. Pour lui :

- **Documents** : Réglages › Copilote › Documents, comme tout le monde (ils passent devant les
  chemins de son fichier).
- **Pays avec / sans visa** : Réglages, comme tout le monde (déjà renseignés en prod).
- **Notes** et **préférence de rôle** : dans son fichier — les clés et leur forme sont dans
  `apply/profile.example.yaml` (`education.gpa_tables`, `role_preference`). Ses valeurs ne
  sont nulle part dans le code.

## 3. Garde-fous tenus

- Un document n'est jamais dans un journal ni dans un prompt : le serveur rend un lien signé
  de 60 s (jamais journalisé), le worker ne lit que des noms, l'extension ne garde ni le
  fichier ni son lien (test de bout en bout).
- Droit au travail : jamais un modèle ; la raison d'une réponse retenue ne contient pas la
  réponse.
- Un relevé ne va pas dans un champ de CV, ni l'inverse : c'est la source du plan qui dit le
  document, jamais un libellé.
- Rien n'est deviné : une langue que deux options pourraient dire, une mention que la liste ne
  propose pas, une préférence qui désigne deux options — tout cela reste à la personne.

## 4. Migrations (Cowork)

Deux, additives, rejouables, testées sur Postgres local avec deux comptes ; aucune appliquée.

- **112** (`supabase/migrations/112_application_official_form.sql`) — table
  `application_official_form` : l'adresse officielle choisie par la personne, une par
  candidature ; https, jamais un agrégateur ; RLS par compte
  (`scraper/tests/test_official_form_db.py`). Sans elle rien ne casse : le copilote ouvre
  l'adresse de l'offre comme avant, et la fiche dit que l'adresse n'a pas pu être enregistrée.
- **113** (`supabase/migrations/113_transcript_document.sql`) — la politique d'écriture du
  stockage `apply-documents` (050) n'admettait que `cv.pdf` et `cover-letter.pdf` : elle admet
  aussi `transcript.pdf` (`scraper/tests/test_copilot_documents_db.py`). Sans elle, le dépôt du
  relevé est refusé par le stockage (Réglages le dit) ; le CV passe.

Retours arrière : `supabase/rollback/112_…_down.sql`, `113_…_down.sql`. 114 n'est pas utilisée.

## 5. Mise en service (Cowork)

1. Fusionner `copilot-q` (PR #37, migration 116), puis cette PR (elle est empilée dessus).
2. Appliquer la 112 et la 113.
3. Déployer l'app ; les workers Railway suivent main ; relancer le worker du Mac une fois le
   checkout principal à jour.
4. Reconstruire l'extension (0.4.0) et la recharger dans Chrome.

## 6. Ce que Ben doit tester

1. Réglages › Copilote › Documents : déposer son CV et son relevé (PDF).
2. Un formulaire Greenhouse : le CV arrive seul, nommé `Prenom_Nom_CV.pdf` ; le panneau dit
   « CV : celui de ton profil Kairo ».
3. Une offre vue sur LinkedIn : la fiche montre « Formulaire officiel » ; coller l'adresse de
   l'annonce chez l'employeur ; « Candidater avec le copilote » ouvre cette page.
4. Sans extension chargée : le message dit qu'elle manque, avec le guide, et l'offre ne part
   pas en Wishlist.
5. Un poste à Londres avec une question de sponsoring : « Yes », avec la raison — ou la
   question posée si son fichier dit le contraire de ses « Pays avec visa ».
6. Dans `apply/profile.yaml` : `role_preference` et ses tables de notes, puis un formulaire
   « only apply to one » et un sélecteur de mentions britanniques.

## 7. Incertain, ou pas fait

- **Lien officiel à la collecte (point 14, partiel).** Le brief demandait de résoudre le lien
  (gh_jid, Lever, Ashby…) sans lire LinkedIn. Fait : la même annonce au catalogue
  (`duplicate_of`), l'adresse donnée par la personne, et la reconnaissance de la plateforme de
  cette adresse (formulaire Lever, Greenhouse, Ashby). Pas fait : garder le lien direct que le
  collecteur reçoit. Indeed le donne et il est jeté (`scraper/sources/jobspy_source.py`,
  `job_url_direct`) ; LinkedIn ne le donne qu'en lisant chaque annonce, ce qui est désactivé
  (`config.yaml`, `linkedin_fetch_description: false`). Il faudrait une colonne au catalogue
  (114 est libre) et toucher à l'écriture du catalogue : un ticket à part.
- Les formulaires du 13/10 (Jump, Virtu) n'ont pas été rejoués : pas d'enregistrement. Les
  règles sont prouvées sur des libellés écrits d'après la note, et sur les vrais formulaires
  Palantir et HRT quand ils existent au banc.
- Stockage : la lecture du lien signé par l'extension est prouvée face à un faux Kairo, pas
  face au vrai stockage de Supabase (prod en lecture seule). Le lien n'est pas restreint à un
  hôte : il vient de l'API de Kairo.
- Un compte public qui choisit un fichier sur l'appareil sans rien déposer dans Kairo : le
  plan ne le sait pas, le fichier n'est pas joint. Le panneau ne propose donc ce choix que
  lorsque le profil a déjà le document.
- Liste qui mêle tranches de GPA et mentions britanniques : la tranche reste la proposition
  par défaut ; la mention de sa table est proposée en premier parmi les autres réponses.
- Ajouté sans être demandé : le fichier joint est nommé `Prenom_Nom_CV.pdf` (le nom du
  stockage, `cv.pdf`, n'est pas celui qu'un recruteur doit lire).

## 8. Relecture (standards et spec)

Deux relectures indépendantes du diff. Corrigé, test rouge d'abord : le dépôt du relevé refusé
par le stockage (bloquant → migration 113) ; l'adresse donnée ignorée après un premier
remplissage ; l'agrégateur ouvert à vide ; « one or more » lu comme « un seul » ; la préférence
de rôle répondant à une question d'études ou de poste actuel ; une préférence en plusieurs mots
ignorée ; un pourcentage sans « % » converti à la proportion ; une réponse de droit au travail
dérivée affichée « sûre », écrite pour une question ouverte, ou lue dans le nom de
l'employeur ; la passe des questions de la page sans les pays déclarés ; des langues cochées
« sûres » quand un niveau est demandé. Laissé en l'état, et dit : le type de document déclaré
dans trois paquets (app, extension, worker — trois langages).
