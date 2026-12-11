# Entretiens › Préparation — rapport (20/10/2026)

Branche `entretiens-prep` (depuis main `d98762c`). **Rien n'est appliqué en base, rien n'est déployé, rien n'est
fusionné** : Cowork applique la 143, fusionne et déploie. Briefs : `entretiens-2` (par entreprise et par catégorie),
`entretiens-3` (par tour, deux niveaux jamais confondus).

## Ce qui change

- **Entretiens › Préparation** (onglet à côté de « Mes entretiens ») : les entreprises par catégorie (fonds
  multi-gérants, teneurs de marché, grandes entreprises tech, banques), celles où tu as déjà passé un entretien en tête.
- **Fiche d'une entreprise** (`/entretiens/preparation/<entreprise>`) : son processus **tour par tour**. Chaque tour a
  son étiquette : « Vérifié · source officielle » (lien + date de lecture), « Vérifié · tu l'as passé le … » (un de
  tes entretiens rattaché au tour, privé) ou « Non officiel · d'après des retours de candidats » (carte à bord
  pointillé sur fond creusé, sources et dates). Dans un tour vérifié, les retours de candidats restent dans un
  encadré à part. Millennium : test en ligne officiel, puis appel RH, premier et deuxième entretien technique, tour
  final avec les gérants, offre — d'après des retours de candidats (QuantNet, Wall Street Oasis, Glassdoor), chacun
  avec sa citation. Trois faits de ta description n'ont aucune source publique : ils le disent à l'écran.
- **Zone d'entraînement de chaque tour** : tes exercices de ce tour ; « Sur le modèle des tiens » (exercices inventés
  par l'IA de Kairo à partir des tiens, pour toi seul) ; « Pour t'y préparer » (exercices inventés du catalogue :
  pandas et données de marché pour le test, probabilités, statistiques, tenue de marché pour les entretiens) ; pour
  les tours qui reviennent sur le test, « À savoir réexpliquer » : tes exercices du test, à cocher quand tu sais les
  expliquer.
- **Rattacher un entretien à un tour** : depuis la fiche (« Relier ton entretien du … ») ou dans le formulaire de
  l'entretien (« Tour (préparation) »). Le tour passe en « Vérifié · tu l'as passé ».
- **Mon plan** (colonne de droite) : choses à travailler proposées d'après l'entreprise ou sa catégorie, rythme par
  semaine, séances cochées, progression de la semaine, **rappel** avant la saison suivante (déduit de l'ouverture
  officielle, sinon de ton offre de cette année, sinon de la date de ton test). Il entre dans « À faire »
  d'Aujourd'hui 7 jours avant.
- **Ton test** (tour passé) : plateforme, langage, durée, tirés de ton entretien — privé. C'est là que « AmplifyME /
  Quantify, Python » apparaît pour toi : aucune source publique ne relie officiellement Millennium à Quantify.
- **Tes exercices chez …** : tant que ton entretien n'est relié à aucun tour (ou si l'entreprise n'a pas de fiche),
  tes exercices et leurs variantes restent visibles dans une carte à part.
- **Mes exemples** (avec ce que tu en retiens), « Bon à savoir », ressources officielles ; une entreprise sans fiche
  hérite de sa catégorie (sa définition, ce qui est commun à ses fiches, ses exercices, son plan).
- **Page catégorie** : ce qui est commun à ses fiches (déduit, avec chez combien c'est vérifié), entreprise par
  entreprise (tours non officiels soulignés en pointillé), exercices.
- **S'entraîner** sur un exercice inventé (catalogue ou variante) : le même écran que pour tes exercices (minuteur,
  mes tests, essais enregistrés dans ton compte).
- **Variantes par l'IA** (`scraper/practice_variants.py`) : script local réservé au propriétaire, sur ton abonnement
  Claude (`claude-cli`). Une variante n'est gardée que si elle ne copie pas l'exercice d'origine (titre, fonction,
  6 mots de suite) et qu'elle se joue (la solution du modèle passe ses tests, le code de départ les fait échouer) ; la
  solution n'est jamais gardée ; le code du modèle tourne sans l'environnement du script.

Ajouter une entreprise ou une catégorie, d'où viennent les infos publiques : `docs/entretiens/PREPARATION.md`.

## Migration à appliquer : 143

- Fichier : `supabase/migrations/143_interview_prep.sql` — six tables par compte (`prep_plan`, `prep_plan_item`,
  `prep_session`, `prep_practice`, `prep_attempt`, `practice_variant`), deux colonnes (`interview.prep_round_key`,
  `interview_exercise.ready_at`), RLS `user_id = (select auth.uid())`, plafonds par compte.
- Numéro : 142 en prod ; PR ouvertes : 131 (#53), 140-141 (#63), 145-148 (#68), 150-152 (#65), 155-156 (#67),
  160-161 (#69), 165 (#70) → 143 libre.
- Additive et rejouable ; retour arrière : `supabase/rollback/143_interview_prep_down.sql` (rejoué down puis up).
- **À appliquer AVANT le déploiement de l'app.** Sans elle, les pages Entretiens (142) tournent à l'identique et la
  Préparation montre le catalogue public en disant « pas encore disponible » pour ce qui est à toi.

## Confidentialité

- Le catalogue public vit dans le dépôt (`app/src/lib/prep/data/`), relu en PR ; il ne lit jamais une donnée de compte.
  Aucune question réelle d'un test dedans, ni dans les tests, les fixtures ou la doc (exercices inventés).
- Ta base, tes captures, tes réponses restent dans les tables de la 142 ; le plan, les séances, les essais, le tour
  passé et les variantes dans celles de la 143, toutes par compte.
- La fiche Millennium ne dit pas que son test se passe sur Quantify (rien de public ne le dit) : ce lien n'existe que
  pour toi, par ton entretien rattaché.

## Vérifications

**CI GitHub bloquée par la facturation du compte : rejouée en local comme `ci.yml`, verte** (20/10, 01:20-01:22) :
- scraper : `ruff check` propre ; `pytest` 2 148 passés, 90 sautés ; transition « plusieurs comptes » 50 passés ;
- bout en bout à travers un vrai PostgREST (base neuve, toutes les migrations dont la 143) : scraper 46 passés ; app
  `tenancy-rest` 14, `capture-rest` 4, `interviews-rest` 3, `prep-rest` 4 ;
- app : `npm test` 853 passés, `tsc` propre, `eslint` 0 erreur (1 avertissement préexistant dans
  `public/practice/python-worker.js`, hors de ce diff), `next build` construit les 8 routes Entretiens.

Tests ajoutés par ce chantier : `scraper/tests/test_interview_prep_db.py` (8, deux comptes en SQL),
`scraper/tests/test_practice_variants.py` (10), `app/src/lib/__tests__/prep-catalog.test.mts` (12, dont « le
catalogue livré ne pose aucun problème »), `prep-exercises.test.mts` (chaque exercice inventé : la solution passe,
le code de départ échoue), `prep-logic.test.mts` (5), `prep-rest.test.mts` (4), témoin du harnais Python.

Écrans vérifiés en Chrome (mode démo, données inventées), 1440 et 390 px, deux thèmes : index, fiche entreprise
(avant et après « Relier »), page catégorie, entreprise sans fiche, exercice inventé et variante jouée jusqu'à
l'essai enregistré ; aucun défilement horizontal, aucune erreur console.

Revue `mp-code-review` en deux axes (standards, spec) : corrigé dans `07cf0b5` (faits non officiels re-sourcés,
AmplifyME sorti du tour 1, niveau du calendrier, « commun » de catégorie avec ses niveaux, résumé d'un tour non
officiel passé, exercices non rangés visibles, duplications).

## Ce que Ben doit tester (après la 143 et le déploiement)

1. Entretiens › Préparation › Millennium : sur « Test en ligne », **Relier ton entretien du …** ; l'étiquette devient
   « Vérifié · tu l'as passé le … », tes 6 exercices apparaissent dans le tour, et dans « Premier entretien technique »
   la liste « À savoir réexpliquer » (coche-en un, recharge : la coche reste).
2. **Créer mon plan**, cocher une séance, lire la date du rappel (l'ouverture des stages Millennium est donnée par
   leur page Étudiants) ; ouvrir Aujourd'hui quand la date approche.
3. Un exercice inventé (« Pour t'y préparer ») : Commencer, Lancer les tests, Enregistrer l'essai.
4. Variantes : `cd scraper && uv run python practice_variants.py --compte <ton e-mail> --entreprise Millennium
   --env-file ../app/.env.local --essai` (dit ce qui serait fait), puis sans `--essai` ; recharge la fiche Millennium :
   « Sur le modèle des tiens ».
5. Une entreprise sans fiche (ex. Point72) : « Pas encore de fiche », ce que dit la catégorie.

## Limites, décisions à prendre

- Variantes par l'IA : **réservées au propriétaire** (script local). Les ouvrir aux autres comptes = un job `llm_job`
  avec quota, une ligne de plus dans la politique de confidentialité, et une vérification en bac à sable : à décider.
- Fiches écrites : Millennium, Citadel, Balyasny, Jane Street, Optiver, IMC. Les autres membres des catégories
  héritent de leur catégorie. Pages lues le 20/10/2026, à relire chaque saison.
- Politique de confidentialité : toujours à compléter pour les Entretiens (🟠 reporté du 19/10, texte proposé dans
  l'audit) avant d'ouvrir la page à tous.
- Audit : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-20-preparation.md` — prêt sous conditions, 0 🔴.
