# « Mon CV » adapté à une offre — le Jury, puis le PDF (21/10/2026)

Demande de Ben (relayée par Cowork, suite de la PR #70) : adapter le CV à une offre avec un jury
de trois lecteurs qui cherchent à rejeter la candidature, décider de chaque correction, puis
seulement composer le PDF, que le copilote joint à CETTE candidature. Pour tous les comptes.
Branche `cv-jury` (sur `cvprep`), migration **175**. Glossaire : `CONTEXT.md` › « Mon CV :
adapter le CV à une offre ». Textes : `docs/cv-jury/COPY.md`. Routage : `docs/LLM-ROUTING.md`.
Décision d'architecture : `docs/adr/0003-pdf-adapte-compose-par-l-app.md`.

## Ce qui est livré

1. **Entrées** : « Adapter mon CV » dans la fiche d'une offre et au bout de chaque ligne de la file
   « À envoyer » (« CV adapté » quand un PDF existe déjà). Page `/cv/offre/<offre>`.
2. **Toujours le CV de base** : « Lancer le jury » appelle `cv_jury_request` ; c'est la BASE qui
   copie les Lignes actuelles de Mon CV (non retirées, sans l'en-tête) dans l'Adaptation. L'écran
   ne fournit jamais le CV. Relancer le jury recopie le CV de base actuel et efface objections,
   décisions et corrections de la passe précédente (l'en-tête du PDF reste) : on ne réécrit
   jamais à partir d'une version adaptée. Le CV de base a changé depuis le jury : l'écran le dit.
3. **Le Jury** (job `cv_jury`, `scraper/cv_jury.py`) : Filtre ATS, Recruteur (10 secondes),
   Manager technique, trois appels **en même temps** (prouvé par un test à barrière), chacun avec
   sa consigne. Chaque Objection : Juge(s), Ligne citée, Gravité (bloquant / important / mineur),
   raison en une phrase, UNE Correction (reformuler, préciser, déplacer, retirer). Dédoublonnage :
   même Ligne + même geste → une Objection, Juges et raisons réunis, Gravité la plus haute.
4. **Relecture** : groupes Ta demande · Bloquant · Important · Mineur · Sans correction possible ;
   Garder / Modifier (texte libre) / Écarter, « Je confirme » pour ce qui est à confirmer, Annuler.
   Garder un texte pour une Ligne écarte l'autre texte gardé sur cette Ligne (« Remplacée… »).
   **Rien n'est appliqué sans décision.**
5. **Ce que je veux en plus** : texte libre, traduit par l'IA en Corrections (deux par passe) qui
   arrivent sous « Ta demande » et se décident comme les autres ; sa parole vaut Source (« mets
   Jan 2028 » rend « Jan » sourcé).
6. **Correction à la main** dans l'aperçu (Modifier la ligne, Monter, Descendre, Retirer, Remettre)
   — possible hors quota, sans jury.
7. **Version adaptée** (aperçu = ce que le PDF montre) puis **PDF d'une page** composé dans l'app
   (`pdf-lib`, Times, rubriques en capitales soulignées, organisation en gras, dates ou lien à
   droite, ligne de technologies en italique, puces) — même rendu pour tous ; resserré jusqu'à
   88 % puis refus clair (« dépasse d'environ N lignes »). Rangé dans le stockage privé
   `cv-adapted/<compte>/<adaptation>.pdf`. Empreinte : l'écran dit quand le PDF ne suit plus les
   décisions. En-tête du PDF (nom, coordonnées) : pré-rempli depuis le profil candidat, ou
   « Reprendre l'en-tête de mon CV » (lu dans le navigateur) ; jamais lu par le worker.
8. **Copilote** : `GET /api/copilot/documents/cv?run=<remplissage>` rend le PDF adapté de l'offre
   de CE remplissage s'il a été composé (`adapted: true`), sinon le CV du compte comme avant ;
   l'extension (**0.4.5**) le fait passer devant le CV de l'appareil et celui du profil.

## Règles d'honnêteté (vérifiées par le code, testées d'abord)

- Une Correction ne peut que reformuler, préciser, déplacer ou retirer : `add` et tout autre geste
  sont jetés. Un déplacement reste parmi les Lignes du même niveau, ou fait passer une rubrique
  entière avant une autre.
- Sources = Lignes du CV de base, notes de la personne sur ces Lignes, faits de parcours du profil
  candidat, sa Demande en plus. **L'offre n'est jamais une source sur la personne.**
- Nombre absent des Sources → Correction écartée (règle `apply/figures.added`, celle de Mon CV) ;
  lien absent → écartée ; coordonnée → écartée. L'Objection reste, sous « Sans correction
  possible », avec la raison (« La correction ajoutait « 30 % », qu'aucune source ne donne. »).
- Terme nouveau sans Source → « À CONFIRMER » avec les mots en cause ; le bouton dit « Je
  confirme ». **Dans une ligne de compétences, un terme que rien ne prouve fait écarter la
  Correction** (jamais une compétence ajoutée sans preuve) ; un terme prouvé ailleurs dans le CV
  (« pandas » dans une expérience) peut y entrer, et l'écran dit d'où il vient.
- Notes scolaires : jamais au modèle — remplacées par ⟦G1⟧, ⟦G2⟧… que le modèle recopie et que le
  code remet ; une Correction qui en perd ou en invente une est écartée. Coordonnées : masquées
  dans les lignes, les notes, les raisons ; l'en-tête n'est jamais lu par le worker (droits par
  colonne).

## Migration 175 (à appliquer par Cowork)

`supabase/migrations/175_cv_jury.sql` — retour arrière `supabase/rollback/175_cv_jury_down.sql`.
ADDITIVE, rejouable. Table `cv_adaptation` (une par offre et par compte, RLS
`(select auth.uid())`, droits par colonne : la personne n'écrit que décisions, corrections,
en-tête et trace du PDF ; le worker que le jury et la demande ; personne ne fournit le CV de base),
RPC `cv_jury_request` (visibilité de l'offre = règle de la 033, cadence `cv_jury` 20 / h) et
`cv_jury_request_more` (deux par passe), type `cv_jury` **ajouté** à `llm_job_kind_check`,
bucket privé `cv-adapted` (PDF, 1 Mo) et ses quatre politiques (un nom par Adaptation, dans le
dossier du compte). Si la fonction `kairo_has_access()` du paywall (#63, 140) existe, la 175 pose
aussi la règle restrictive `paywall` sur la table ; sinon rejouer la 175 après la 140 (ou ajouter
`public.cv_adaptation` à la liste de la 170 du paywall).

Ordre : appliquer la 175 → fusionner (Railway suit main : le worker sait le job `cv_jury`) →
`./deploy.sh` (app) → reconstruire ET recharger l'extension 0.4.5. Sans la 175 : la page dit
« L'adaptation du CV arrive bientôt sur ton compte », le copilote rend le CV comme avant.

## Décisions prises par défaut — à confirmer par Ben

- **Quota** : une passe du jury = 1 du quota `cv_sheets_per_month` (20 / 200), comme demandé ; la
  Demande en plus ne compte pas de passe (mais sa dépense compte dans le plafond du compte). Deux
  demandes par passe (au-delà : relancer). Majorant d'une passe : 33 000 / 6 500 tokens ; un Pro au
  maximum de tous ses quotas reste sous 4 $ (test mis à jour : le plus cher de fiche ou jury).
- **Une Adaptation par offre** : relancer efface les décisions de la passe précédente (confirmation
  en ligne) ; le PDF déjà composé reste utilisé par le copilote tant qu'il n'est pas recomposé ou
  supprimé.
- **« À confirmer » au mot près** : tout mot nouveau absent des Sources est listé (y compris un mot
  courant comme « weekly ») — plus de bruit, mais aucun ajout passé sous silence.
- **Le PDF est composé par l'app**, pas par le worker (ADR 0003) : possible hors quota, immédiat.
- **Une page** obligatoire (refus clair au-delà, pas de deuxième page).
- **Le PDF adapté passe devant** le CV choisi sur l'appareil dans le panneau de l'extension.

## Ton CV de base (vérifié le 21/10, lecture seule en prod)

- Rien dans le code, les tests ni les docs ne pointe vers `CV_Benjamin_Abensur_Excel.pdf`. Le
  seul « Flare AIO » listé comme projet était dans `scraper/me.yaml` (ton changement, repris et
  commité dans cette branche) et dans un brief terminé du 17/09 (`PROMPT-ELIGIBILITE-EXIGENCES`,
  déplacé dans `docs/archive/prompts/`, texte inchangé : c'est l'historique). `apply/answers.md`
  garde « jamais « fondateur de Flare AIO » » : c'est une règle d'honnêteté de ton CV.md § 8, pas
  un projet. Ton `apply/profile.yaml` (local) pointe déjà vers `CV_Benjamin_Abensur_General.pdf`.
- **Mon CV ne lit pas le fichier du vault** : « Lire mon CV » lit le PDF déposé dans Réglages ›
  Copilote — et ton compte n'en a **aucun** dans le stockage. Tes 39 lignes enregistrées le 20/10
  à 22:40 correspondent au PDF du 21/10 à **37 sur 39** : les deux puces de Kairo ont changé
  depuis (« Nightly Python pipeline… », « Contact CRM… »). Le jury partirait donc de l'ancienne
  version de ces deux lignes.
- Pour que tout suive le nouveau PDF : Réglages › Copilote › Documents › déposer
  `Brain/CV/CV_Benjamin_Abensur_General.pdf` (le copilote du cloud et « Lire mon CV » le liront),
  puis Mon CV › « Relire mon CV » → les 37 lignes gardent leur fiche, les 2 puces de Kairo sont
  remplacées. (Sans dépôt : « Lire un PDF de cet appareil » marche aussi.)
- Rendu du PDF adapté sur ton vrai CV, sans correction : quasi identique à celui de `cv.py`
  (même page, mêmes rubriques, dates à droite, « Remote · Jun – Sep 2024 » à droite comme chez
  toi). Différences : le gras ne couvre que l'organisation (le code ne sait pas où tu mets du gras),
  les chiffres en gras de `cv.py` ne le sont pas.

## Ce que Ben doit tester (avec son vrai CV, une fois en prod)

Offre d'exemple : « 2027 Technology Developer Summer Internship Programme London » (Barclays,
`e9f4c4db-59de-4d5c-b387-3d18222893ce`, réservée au propriétaire, texte de 7 158 caractères).

1. Avant : déposer le PDF du 21/10 et relire Mon CV (ci-dessus).
2. Fiche de l'offre → « Adapter mon CV » → « Lancer le jury ». Mac : le Jury passe par le worker
   de captures s'il est installé (sinon au prochain passage du LaunchAgent, 30 min au plus).
3. Lire les objections : la Ligne citée est-elle la bonne ? Une correction « Bloquant » est-elle
   vraiment bloquante pour Barclays ? Chercher une correction qui invente (un chiffre, un outil,
   « C# » ou « Kubernetes » ajouté aux compétences) : elle doit être sous « Sans correction
   possible » ou « À CONFIRMER », jamais gardable d'un clic.
4. Garder, écarter, modifier ; « Je confirme » sur une correction à confirmer.
5. « Ce que je veux en plus » : « remonte ReCHor, mets Jan 2028 » → les deux corrections
   apparaissent sous « Ta demande » ; les garder.
6. Corriger une ligne à la main, monter / descendre une puce, retirer une ligne, la remettre.
7. « Composer le PDF » : une page ? lisible ? Ouvrir le PDF, copier son texte (un ATS lit ce texte).
8. Candidater à cette offre avec le copilote (extension **0.4.5** rechargée) : le champ CV reçoit le
   PDF adapté (nom « Benjamin_Abensur_CV.pdf »), pas le CV général. Une autre offre : le CV général.
9. Relancer le jury après avoir changé Mon CV : l'écran le disait ; les décisions repartent à zéro.

## Vérifications faites

- Tests SQL à deux comptes (`scraper/tests/test_cv_jury_db.py`, 12) : isolation, création par la
  RPC seule, offre réservée, CV de base vide, copie du CV de base et remise à zéro, droits par
  colonne, formes refusées, un job au bon backend, deux demandes par passe, cadence, stockage du
  PDF, migration rejouée puis retirée.
- Worker (`scraper/tests/test_cv_jury.py`, 25) : prompt sans note ni coordonnée, consignes des
  trois Juges, ancrage (nombre, compétence, lien, note, déplacement, profil et notes comme
  sources, Demande en plus comme source), dédoublonnage, job (trois Juges en même temps, une
  passe = 1, propriétaire sans usage, hors quota, service coupé, offre réservée, panne sans fuite
  dans le journal, demande ajoutée aux corrections précédentes).
- App : `cv-adapt.test.mts` (11 : rien sans décision, Modifier, Je confirme, retirer, déplacer,
  une correction de texte par ligne, demande et corrections à la main, rubriques, groupes,
  empreinte, relecture prudente), `cv-adapted-pdf.test.mts` (4 : une page, Times, texte lisible
  par pdf.js, droite / gras, trop long), `copilot-routes.test.mts` (+3 : PDF adapté du bon
  remplissage, jamais celui d'un autre, repli sur le CV), extension `documents.test.mts` (+2).
- Suites complètes : app 1 044 / 1 044 ; extension (typecheck + 120 tests unitaires) ; scraper :
  voir la PR. tsc, eslint, ruff propres.
- Écran (mode démonstration, `next dev`) : 1440 et 390 px, thèmes sombre et clair, aucun
  défilement horizontal, aucune erreur console ; Garder, Je confirme, Écarter, composer le PDF.

## Limites

- « À confirmer » est lexical : une reformulation qui change le sens avec des mots déjà présents
  ailleurs dans le CV n'est pas détectée — d'où la relecture obligatoire de chaque correction.
- Les dates d'une entrée sont reconnues à droite par motif (année, mois, « Present ») ; une entrée
  sans « · » avant la date garde tout à gauche.
- Le Jury lit au plus 8 000 caractères de l'annonce ; une annonce sans texte n'a que son titre.
- Pas de lien entre la page Entretiens et l'Adaptation (comme pour Mon CV).
