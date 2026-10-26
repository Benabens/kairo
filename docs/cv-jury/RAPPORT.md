# « Mon CV » adapté à une offre — le Jury, puis le PDF (21/10/2026, page refaite le 26/10)

Demande de Ben (relayée par Cowork, suite de la PR #70) : adapter le CV à une offre avec un jury
de trois lecteurs qui cherchent à rejeter la candidature, décider de chaque correction, puis
seulement composer le PDF, que le copilote joint à CETTE candidature. Pour tous les comptes.
Branche `cv-jury` (rebasée sur main le 26/10, PR #82 comprise), migration **179** (175 à 178 sont
prises en prod). Glossaire : `CONTEXT.md` › « Mon CV :
adapter le CV à une offre ». Textes : `docs/cv-jury/COPY.md`. Routage : `docs/LLM-ROUTING.md`.
Décision d'architecture : `docs/adr/0003-pdf-adapte-compose-par-l-app.md`.

## Refonte de la page (26/10, demande de Ben : « dégueulasse »)

Brief Cowork du 26/10 ; audit des concurrents : `AUDIT-CONCURRENTS.md` ; textes : `COPY.md` ;
captures avant / après : `captures/` ; vérifications rejouables : `verifier.mjs` (parcours),
`verifier-a11y.mjs` (axe-core). Avant : deux colonnes de texte sans lien entre elles, des icônes
sur chaque ligne de l'aperçu, ni verdict, ni filtre, la demande en plus enterrée en bas.

- **Vue scindée** (≥ 1100 px) : à gauche le CV en **page A4** à la mise en page du PDF (règles
  communes `lib/cv/entry.ts`, Times, rubriques soulignées, dates à droite), **toujours page blanche à texte
  noir comme le PDF, dans les deux thèmes** (correction demandée par Ben le 26/10 ; jetons `--paper-*`, contrastes
  mesurés sur le rendu : texte ≥ 16,8:1, repères 5,0 à 6,3:1) ;
  à droite **le panneau du jury**, collant. Façon « mode suggestion » d'un traitement de texte.
- **Lien dans les deux sens** : survoler une objection éclaire sa ligne ; cliquer la ligne citée la
  fait venir à l'écran (et ouvre l'onglet CV sur téléphone) ; une ligne visée porte un **repère de
  marge** (nombre, couleur de la plus grave, pointillé si conflit, coche quand tout est décidé) ;
  cliquer une ligne du CV ouvre son **inspecteur** : ce que le jury en dit + correction à la main
  (modifier, monter, descendre, retirer, remettre). Un seul arrêt de tabulation pour le CV (↑ / ↓,
  Entrée).
- **Verdict d'une ligne par juge**, jamais de score : « Te rejetterait en l'état » / « Hésiterait »
  / « Passerait, à des détails près » / « Rien à redire », et « N à décider ». Un clic filtre le
  panneau sur ce juge (et ouvre le premier bac où il a quelque chose). Tri : Gravité · Ordre du CV.
- **Cartes d'objection** : ligne citée, juge(s), gravité, raison, **correction en diff mot à mot**
  (barré → surligné), Garder / Modifier / Écarter (« Je confirme » quand un mot n'a pas de source).
  Décidée, la carte se replie ; la ligne change aussitôt dans le CV (surlignée, et un éclair bref).
- **Conflits** : sur une ligne, deux juges qui tirent en sens contraires (deux textes, deux
  déplacements, un retrait contre autre chose) sont réunis dans une carte CONFLIT, options
  séparées par « ou » : la personne garde l'une (l'autre est écartée) ou écarte les deux.
- **Bacs à part** (pattern Kickresume) : « À confirmer » (mot sans source, avec les mots en cause)
  et « Sans correction » (avec la raison de l'écart).
- **Avant / après** : « Version adaptée » ↔ « CV de base ». **Annuler sur plusieurs niveaux** :
  ⌘Z / ⇧⌘Z et deux boutons (80 niveaux).
- **« Ce que je veux en plus »** en tête du bac Corrections une fois le jury lu ; le résultat arrive
  juste dessous, sous « Ta demande : « … » ».
- **Fin de parcours** : « N décidées sur M » + barre, puis « Générer le PDF » (pied collant) ;
  ensuite « Télécharger » / « Régénérer », et « Le copilote joindra ce PDF à ta candidature à cette
  offre ». Rien de changé côté copilote (route `/documents/cv?run=`, extension 0.4.6).
- **États** : avant le jury (explication + les trois juges), jury en file (squelettes, correction à la
  main possible), hors quota / plafond / coupé / erreur (bandeau, jamais de refus sec : main + PDF),
  CV de base changé depuis le jury (bandeau + « Relancer le jury »), rien à redire. En
  démonstration, `?etat=nouveau|attente|quota|rien|change` montre chaque état (ignoré avec un compte).
- **Téléphone (390 px)** : onglets soulignés **Jury · CV**, un panneau à la fois, pied collant ;
  panneau bord à bord, dates des entrées sous l'intitulé.
- **Clavier et lecteurs d'écran** : j / k d'une objection à l'autre, g garder, e écarter, m modifier
  (seulement quand le focus est dans la vue, WCAG 2.1.4), Échap ferme l'inspecteur ; onglets au
  motif ARIA (← / →) ; chaque décision s'annonce (« Correction gardée : l'aperçu est à jour. 3
  décidées sur 7. ») ; le nom d'une ligne reprend son texte puis son état (WCAG 2.5.3).
- Logique pure ajoutée (`lib/cv/adapt.ts`, testée) : `clash` / `conflictsOf` / `settle`, `trayOf`,
  `verdictsOf`, `progressOf`, `objectionsByLine`, `wordDiff`. Garder un retrait écarte désormais
  une correction déjà gardée sur la même ligne (et l'inverse) — avant, le retrait l'emportait sans
  le dire.

**Revue de code avant la PR (mp-code-review, deux relectures : standards du dépôt, conformité au
brief)** — corrigé : « g » cliquait « Je confirme » sur une carte à confirmer et gardait la première
option d'un conflit (désormais : jamais d'attestation au clavier, pas de raccourci dans un conflit) ;
« Annuler » laissait l'autre correction « Remplacée » ; « Remettre » sans effet sur une puce partie
avec son entrée ; une correction gardée masquée par une correction à la main antérieure (la plus
récente l'emporte maintenant, dans les deux sens) ; décisions perdues après un `await` (état
périmé) et écritures qui pouvaient arriver dans le désordre (elles partent maintenant en file ;
un refus recale l'écran sur la base) ; le CV sans arrêt de tabulation après le retrait de la ligne
qui l'avait ; la confirmation en ligne sans focus ni Échap ; le bandeau « CV de base changé »
masqué par un état quota ; le survol qui ne faisait pas venir la ligne (après 280 ms d'arrêt, le
panneau étant collant) ; pas de « Modifier » dans un conflit ; le verrou nommé `kairo_paywall_guard`
posé sur la table (en plus du refus explicite des RPC) ; CSS : plus de lecture du thème ni d'ombre,
rayons en tokens, éclair en opacité. Gardé exprès (et pourquoi) : un Conflit = deux corrections de
juges différents qui s'excluent (le code ne sait pas lire le « sens » d'une reformulation, mais il
sait qu'on ne peut en garder qu'une) ; le verdict d'un juge ne change pas après les décisions (c'est
ce qu'il a lu ; « Tout est décidé » le complète) ; relancer le jury garde le PDF déjà généré jusqu'à
ce qu'il soit régénéré ou supprimé (décision par défaut du 21/10, l'écran dit qu'il ne suit plus) ;
la cadence `cv_pdf` (30 PDF / h, règle des routes coûteuses de CLAUDE.md) ; les raccourcis j / k /
e / m (PRODUCT.md : « Keyboard-first »).

**Rebasée le 26/10 sur main après la DA « AIApply » (#84) et Next 15.5.28 (#94)** : « Adapter mon CV à cette offre » est
replacé dans les nouvelles actions de la fiche (pilule) ; la page prend d'elle-même Outfit, la coque sans barre du haut et
les segments en onglets soulignés ; panneau, bandeaux et confirmation passent au rayon `--r-5`. Captures « après » prises
dans cette DA (les « avant » sont dans l'ancienne).

Conflits signalés entre skills et décisions verrouillées (la décision gagne) : no-slop-ui proscrit
le mélange serif / sans — l'aperçu garde Times parce que c'est le document (le PDF est en Times) ;
DESIGN.md réserve les capitales aux badges — les rubriques du CV restent en capitales dans l'aperçu
parce que le PDF les écrit ainsi ; impeccable proscrit les filets latéraux colorés — supprimés de
cette page (le diff et les fonds teintés les remplacent).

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
   l'extension (**0.4.6**) le fait passer devant le CV de l'appareil et celui du profil.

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

## Migration 179 (à appliquer par Cowork AVANT la fusion)

`supabase/migrations/179_cv_jury.sql` — retour arrière `supabase/rollback/179_cv_jury_down.sql`.
Renumérotée le 26/10 (175 = `company_target`, 176-178 = courrier, toutes en prod). ADDITIVE,
rejouable, testée après 178 sur une base locale montée de 001 à 179. Table `cv_adaptation` (une par
offre et par compte, RLS `(select auth.uid())`, **règle restrictive `paywall` posée sans condition**
— 140 et 170 sont en prod —, droits par colonne : la personne n'écrit que décisions, corrections,
en-tête et trace du PDF ; le worker que le jury et la demande ; personne ne fournit le CV de base),
RPC `cv_jury_request` (visibilité de l'offre = règle de la 033, cadence `cv_jury` 20 / h) et
`cv_jury_request_more` (deux par passe, après un jury lu) — **les deux refusent sans abonnement**
(indice `cv_jury:paywall` ; elles passent outre la RLS) —, type `cv_jury` **ajouté** à
`llm_job_kind_check` (lu comme la 177 : les deux formes de Postgres, refus si la contrainte est
illisible), cadences `cv_jury` et `cv_pdf`, bucket privé `cv-adapted` (PDF, 1 Mo) et ses quatre
politiques. Aucune fonction n'a d'UPDATE / DELETE sans WHERE (garde-fou pg-safeupdate vert).

Ordre : **appliquer la 179** → fusionner (Railway suit main : le worker `kairo-llm-worker` sait le
job `cv_jury` ; le LaunchAgent du Mac aussi, après mise à jour de son checkout) → `./deploy.sh`
(app) → l'extension **0.4.6** (dans la branche ; main est en 0.4.5, celle de #88) à reconstruire ET recharger. Sans la 179 : la page dit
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

## Essai réel sur ton compte : pas fait dans cette session

Le brief le demandait (ton CV contre « 2027 Technology Developer Summer Internship Programme
London », Barclays, `e9f4c4db-…`). Vérifié en lecture : l'offre est au catalogue (7 158
caractères, réservée au propriétaire, pas expirée), ton CV de base a 39 lignes (lu le 20/10), la
179 n'est pas en prod. Le garde-fou du mode auto a ensuite **refusé** la lecture du contenu de ton
CV et de l'offre en prod (« Production Reads »), puis la piste d'un passage local du jury par ton
abonnement : je n'ai rien contourné. L'essai se fait donc en prod, une fois la 179 appliquée et
l'app déployée — pas à pas ci-dessous (≈ 10 min). Ce qui est vérifié à la place : le parcours
complet sur la démonstration (15 vérifications, `verifier.mjs`), la forme du jury écrite par le
worker relue par l'app (témoin `scraper/tests/fixtures/cvjury/objections.json`), et les tests du
worker.

## Ce que Ben doit tester (avec son vrai CV, une fois en prod)

Offre d'exemple : « 2027 Technology Developer Summer Internship Programme London » (Barclays,
`e9f4c4db-59de-4d5c-b387-3d18222893ce`, réservée au propriétaire, texte de 7 158 caractères).

1. Avant : déposer le PDF du 21/10 et relire Mon CV (ci-dessus).
2. Fiche de l'offre → « Adapter mon CV à cette offre » → « Lancer le jury ». Mac : le Jury passe par le worker
   de captures s'il est installé (sinon au prochain passage du LaunchAgent, 30 min au plus).
3. Lire le verdict des trois juges en tête du panneau : est-il juste pour Barclays ? Survoler une
   objection : la bonne ligne s'éclaire-t-elle ? Lire les objections : la Ligne citée est-elle la bonne ? Une correction « Bloquant » est-elle
   vraiment bloquante pour Barclays ? Chercher une correction qui invente (un chiffre, un outil,
   « C# » ou « Kubernetes » ajouté aux compétences) : elle doit être sous « Sans correction
   possible » ou « À CONFIRMER », jamais gardable d'un clic.
4. Garder, écarter, modifier ; « Je confirme » sur une correction du bac « À confirmer » ;
   trancher un conflit s'il y en a ; ⌘Z pour revenir en arrière ; « CV de base » / « Version
   adaptée » pour comparer.
5. « Ce que je veux en plus » : « remonte ReCHor, mets Jan 2028 » → les deux corrections
   apparaissent sous « Ta demande » ; les garder.
6. Cliquer une ligne du CV : la corriger à la main, monter / descendre une puce, la retirer, la
   remettre. Sur ton téléphone : onglets Jury / CV.
7. « Générer le PDF » : une page ? lisible ? Ouvrir le PDF, copier son texte (un ATS lit ce texte).
8. Candidater à cette offre avec le copilote (extension **0.4.6** rechargée) : le champ CV reçoit le
   PDF adapté (nom « Benjamin_Abensur_CV.pdf »), pas le CV général. Une autre offre : le CV général.
9. Relancer le jury après avoir changé Mon CV : l'écran le disait ; les décisions repartent à zéro.

## Vérifications faites

- **26/10 (refonte + rebase)** : app 1 149 / 1 150 (1 sauté : demande une base locale), dont
  `cv-adapt.test.mts` 22 (conflits, bacs, verdicts, progression, diff, retrait contre texte,
  annuler qui libère, main puis jury, remettre une puce, « décidée » une seule règle) ;
  tsc, eslint propres. SQL (base locale 001 → 179, port à part) : `test_cv_jury_db.py` 13 (+ le
  refus sans abonnement et le verrou nommé), `test_paywall_db.py` (chaque table d'un compte porte le verrou),
  `test_safeupdate_db.py` (balayage) — 39 verts. Parcours `verifier.mjs` : 20 / 20 (survol,
  épinglage, retrait et Remettre, ⌘Z / ⇧⌘Z, conflit, annuler qui libère, inspecteur, main puis jury,
  entrée retirée puis remise, filtres, bacs, j/g, « g » ne confirme jamais, avant / après, onglets
  au clavier, annonce, PDF, 390 px sans défilement horizontal) ; suite `ci-rest` rejouée en local
  (scraper 53, app 44, dont les écritures du worker sans relecture), aucune erreur
  console. axe-core : 0 violation sur 18 états (deux thèmes, 1440 et 390). Captures regardées une
  à une, retouchées jusqu'à ce qu'elles tiennent (texte du CV trop petit, barre du PDF en double,
  conflit en boîte dans la boîte, espace mangée du diff, puces collées sur téléphone, cascade CSS).
- **21/10** : tests SQL à deux comptes (`scraper/tests/test_cv_jury_db.py`, 12) : isolation, création par la
  RPC seule, offre réservée, CV de base vide, copie du CV de base et remise à zéro, droits par
  colonne, formes refusées, un job au bon backend, deux demandes par passe, cadence, stockage du
  PDF, migration rejouée puis retirée.
- Worker (`scraper/tests/test_cv_jury.py`, 25) : prompt sans note ni coordonnée, consignes des
  trois Juges, ancrage (nombre, compétence, lien, note, déplacement, profil et notes comme
  sources, Demande en plus comme source), dédoublonnage, job (trois Juges en même temps, une
  passe = 1, propriétaire sans usage, hors quota, service coupé, offre réservée, panne sans fuite
  dans le journal, demande ajoutée aux corrections précédentes).
- App : `cv-adapted-pdf.test.mts` (4 : une page, Times, texte lisible par pdf.js, droite / gras,
  trop long), `copilot-routes.test.mts` (+3 : PDF adapté du bon remplissage, jamais celui d'un
  autre, repli sur le CV), extension `documents.test.mts` (+2).

## Limites

- « À confirmer » est lexical : une reformulation qui change le sens avec des mots déjà présents
  ailleurs dans le CV n'est pas détectée — d'où la relecture obligatoire de chaque correction.
- Les dates d'une entrée sont reconnues à droite par motif (année, mois, « Present ») ; une entrée
  sans « · » avant la date garde tout à gauche.
- Le Jury lit au plus 8 000 caractères de l'annonce ; une annonce sans texte n'a que son titre.
- Pas de lien entre la page Entretiens et l'Adaptation (comme pour Mon CV).
- L'aperçu suit la mise en page du PDF mais pas son échelle : le texte ne descend pas sous 13 px
  (Times à 11 px se lit mal à l'écran) ; c'est le PDF généré qui dit s'il tient sur une page.
- Le diff est mot à mot : une virgule retirée devant un mot ajouté se voit comme « , » barrée.
