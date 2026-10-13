# Copilote — points 23 à 27 du test réel (13/10/2026 au soir)

Branche `copilot-r3`, PR #39. Source : le brief de Cowork du 13/10 au soir et la note du test réel
(« Série de 9 », lignes 23 à 27). Rien n'est appliqué ni déployé par cette session. Valable pour
tous les comptes : rien n'est écrit pour une personne, une école ou un employeur — les valeurs
de Ben sont dans son profil. **Aucune migration** (117 à 119 restent libres).

## 1. Point par point

| # | Constat | Cause (prouvée comment) | Ce qui change |
|---|---|---|---|
| 24 | « À VÉRIFIER » posée sur le libellé : on ne lit plus la fin de la question | La géométrie accrochait l'étiquette au coin haut-droit du champ en ne connaissant que les boutons et les bords de la page — rien du texte. Reproduit avant de corriger : 47 cas sur 84 (les 20 formulaires du banc + le mode générique, 4 largeurs) | Le calque relève ce que la page montre autour des champs ; l'étiquette prend la première place libre : à droite du champ, dessous, dessus — sinon elle se tait, le liseré reste. § 2 |
| 23 | Un texte collé dans des champs qui attendaient l'adresse d'une vidéo ; avec des chiffres retirés du CV | Le relevé ne portait pas l'en-tête de la carte (« VIDEO PROMPTS… URL ») ; la banque de réponses n'avait pas suivi le CV | L'en-tête de section voyage avec chaque question ; vidéo → « à toi » ; lien → jamais un texte ; le modèle n'ajoute aucun nombre ; un brouillon dit quels chiffres il cite ; `apply/answers.md` réaligné. § 3 |
| 25 | « Electrical Engineering » pour « Communication Systems » | Les autres noms déclarés étaient déjà lus d'abord ; mais sans option correspondante, la discipline partait au modèle, qui en choisissait une voisine | La discipline sort de ce qu'un modèle peut lire. Ses noms, dans son ordre, sinon « à toi » avec la raison. Réglages : « Autres noms de ton domaine ». § 4 |
| 26 | Seul « Python » coché | Le profil n'avait pas de place pour les langages : la question allait au jugement | `skills.programming_languages` (profil, Réglages) ; choix multiple : tout ce qui correspond, rien d'autre. § 5 |
| 27 | « June / July 2028 » pour un diplôme en janvier | Le mois était lu dans le bloc « Education », les listes de dates et les champs « date de diplôme » (lot copilot-q) — pas ailleurs | Listes de MOIS, « by June 2028… ? », formes « MM/YYYY », date de début : le mois du profil, ou la question. § 6 |

## 2. Point 24 — l'étiquette ne recouvre plus rien

Fichiers : `extension/src/page/marks/place.ts` (géométrie, pure), `index.ts` (relevé de la page),
`sheet.ts`.

- **Ce qui est relevé** : chaque ligne de texte affichée, les contrôles, images et dessins, les
  autres champs marqués, les étiquettes déjà posées. Pas ce qui est masqué, transparent ou replié
  (bloc « révélé si… » de Jane Street), ni un texte réservé aux lecteurs d'écran.
- **Où elle se pose**, dans l'ordre : à droite du champ, à sa hauteur ; dessous (à droite, puis à
  gauche) ; dessus (de même). Toujours collée au bord du champ, hors de la zone de saisie, à 2 px
  au moins de tout texte, jamais sur un bouton ni hors de la page.
- **Aucune place libre** : pas d'étiquette. Le liseré épais reste (l'état ne repose toujours pas
  sur la couleur seule : épaisseur, tirets), la bulle au survol aussi, et `has()` dit toujours
  vrai — un champ incertain reste écrit avec sa marque. C'est un choix : mieux vaut le liseré seul
  qu'une question illisible. À dire si tu préfères autre chose.
- **Coût** : le texte de la page n'est relu que si sa mise en page a pu changer (mutation,
  redimensionnement, fin de transition, police chargée, défilement d'un conteneur) — pas au
  défilement de la fenêtre, au survol ni au focus. Mesuré : 0,4 à 2,7 ms par relevé sur les
  formulaires du banc, 5 ms sur le plus lourd (Jane Street, 8 122 nœuds de texte).

Mesures (banc, `extension/bench/marks-labels.spec.ts`, 20 vrais formulaires + mode générique) :

| Largeur | Étiquettes sur du texte, avant | après | Étiquettes posées, après |
|---|---|---|---|
| 1440 px | 10 formulaires sur 21 | 0 | 415 sur 416 |
| 1280 px | 10 sur 21 | 0 | 415 sur 416 |
| 768 px | 10 sur 21 | 0 | 414 sur 416 |
| 390 px | 17 sur 21 | 0 | 379 sur 416 (91 %) |

À 390 px, 37 champs n'ont nulle part où poser l'étiquette (libellé long au-dessus, texte d'aide
dessous, pas de marge) : ils gardent le liseré. Le copilote tourne dans un Chrome de bureau ; 390
px est la borne basse éprouvée, pas un usage.

Captures avant / après (formulaires enregistrés du banc, mêmes champs marqués) :
`docs/copilot-r3/captures/` — Greenhouse (Monzo, 1280 px ; Datadog, 390 px), Lever (Palantir,
768 px), Ashby (OpenAI, 1280 px). Le mode générique passe avant comme après (libellés courts) ;
sa preuve est le formulaire témoin à libellé long (`tests/page/marks-labels.spec.ts`).

Lisibilité de l'étiquette (WCAG 2.1 AA, revue du 13/10) — son dessin n'a pas changé, sa place si :

| Critère | Mesure | Verdict |
|---|---|---|
| 1.4.3 Contraste du texte | « À VÉRIFIER » / « À TOI » : 10,0:1 (11 px, graisse 600) ; coche et bulle : 17,0:1 | tenu |
| 1.4.11 Contraste hors texte | liseré en deux tons accolés (10,0:1 entre eux, donc ≥ 3:1 contre tout fond) | tenu, inchangé |
| 1.4.1 Pas la couleur seule | épaisseur, tirets, étiquette, coche ; étiquette absente : épaisseur et tirets distinguent encore « à vérifier », « à toi » et « sûr ». La coche d'un champ relu se pose à sa taille (18 px), donc presque toujours | tenu |
| 1.4.4 / 1.4.10 Zoom, largeur étroite | place recalculée au redimensionnement ; aucun débordement horizontal ; éprouvé à 390 px | tenu |
| 2.1.1, 2.4.3, 4.1.2 Clavier, lecteur d'écran | calque inerte, hors de l'ordre de tabulation, masqué aux lecteurs d'écran : c'est le panneau qui porte les états | inchangé |
| 2.5.5 Taille de cible | sans objet : l'étiquette ne reçoit aucun clic | — |

Deux réserves, mineures : quand aucune place n'est libre, le nom de l'état (« À VÉRIFIER ») n'est
plus écrit dans la page — il reste dans la bulle au survol et dans le panneau ; et rien n'a été
essayé avec un vrai lecteur d'écran (le chemin de code n'a pas changé).

Vu en passant, pas touché : chez Lever, le liseré d'un groupe de boutons radio n'entoure que la
première option (`drivers/native.ts`, ancre du groupe) — visible sur la capture Palantir.

## 3. Point 23 — vidéo, lien, chiffres

**L'en-tête de section** (`extension/src/page/survey.ts`, `sectionOf`) : le `group` d'une question
porte désormais le titre le plus proche avant elle et le texte d'explication posé dessous (400
caractères). Du texte seulement : un bloc qui est ou porte une partie de formulaire (un champ,
même caché, une zone de dépôt, un bouton) n'y entre jamais — le relevé reste sans valeur. Chez Lever chaque carte a son titre (Palantir : 35 questions sur 36). Le formulaire
Palantir du test n'est pas au banc : le témoin reprend le balisage de Lever relevé sur un vrai
formulaire, avec le titre cité dans la note.

**Ce qu'une question attend** (`scraper/apply/expects.py`), lu dans son libellé, son aide ou son
en-tête :
- une vidéo → « à toi », avec la raison (« Cette question attend une vidéo, pas un texte
  (« VIDEO PROMPTS… ») : enregistre-la, puis colle son lien ici. ») ; ni brouillon, ni fait du
  profil, ni appel au modèle ;
- un lien → seul un lien y entre (LinkedIn, GitHub, site du profil quand la question les
  demande) ; tout autre texte est retiré, d'où qu'il vienne.
Étroit exprès : « your experience with video editing » ou une question qui cite une adresse
restent ordinaires. Quand la règle s'applique à tort, elle demande — elle n'écrit rien.

**Les chiffres** (`scraper/apply/figures.py`) :
- l'adaptation d'un brouillon par le modèle est jetée si elle contient un nombre qui n'est ni
  dans le brouillon ni dans l'offre (la consigne l'interdisait ; c'est maintenant vérifié) ;
- un brouillon dit quels chiffres il cite, hors ceux du profil : « Il cite des chiffres (35,
  37k, 160+) : vérifie qu'ils sont toujours ceux de ton CV. »
- `apply/answers.md` (la banque du compte de Ben) relue contre le CV en vigueur : « 16,000+ »,
  « 35 career boards », « Indeed/LinkedIn », « 37k lines » retirés ; camp d'été à 80 enfants et 15
  animateurs (elle disait 100 et 20). **À valider par Ben** : ce sont ses mots.

**Ce qui n'est PAS fait, et pourquoi.** « Ne citer que des chiffres du CV en vigueur » ne peut
pas être vérifié par le code aujourd'hui : il n'a du CV que le PDF, et le worker du copilote
n'ouvre pas les documents d'un compte (règle posée par la PR #38). Deux façons d'y arriver, à
décider : (a) extraire le texte du CV au dépôt (Réglages › Documents), le garder à côté du
profil, et refuser tout chiffre qui n'y est pas ; (b) en rester là — le brouillon nomme ses
chiffres, la personne les vérifie. (a) est un petit chantier à part, après la fusion de la #38.

## 4. Point 25 — la discipline

`scraper/apply/fill.py` : `education.field` sort de `_FACTS` (ce qu'un modèle peut lire). Dans le
bloc « Education » de Greenhouse comme sur une liste ordinaire : la discipline du profil, puis
ses autres noms déclarés (`education.field_aliases`) dans l'ordre où la personne les a écrits ;
aucun n'est une option → « à toi », avec la raison (ses noms essayés, et où en ajouter). Une
lecture du modèle posée par un dossier d'avant ne revient pas, sauf si elle l'a validée.

**Remplace**, pour la discipline seulement, la décision du 13/10 au matin (« le modèle dit un
fait du profil dans les mots d'une liste » — l'exemple était justement la discipline). Les tests
qui portaient l'ancienne décision suivent la nouvelle.

Réglages › Profil candidat › Études : « Autres noms de ton domaine » (tous les comptes ; le
propriétaire garde son fichier).

## 5. Point 26 — les langages de programmation

`scraper/apply/skills.py`, sans modèle. Une option est reconnue par les langages qu'elle NOMME
(« C / C++ », « JS / TS », « Python 3 ») : « Java » n'est pas « JavaScript », « C » ni « C++ » ni
« C# ».
- choix multiple : toutes les options qui nomment un de ses langages ; « à vérifier » si une
  option cochée en nomme aussi un autre (« Java or Kotlin ») ou si la liste propose autre chose
  que des langages (« Excel ») ;
- champ libre : sa liste, telle qu'elle l'a écrite ;
- choix unique (« lequel préfères-tu ? ») : « à toi », toujours — une préférence n'est pas un
  fait du profil ; la raison nomme ceux des siens que la liste propose ;
- pas de langage dans le profil → la question est posée, et dit où les écrire.
Une liste de langues parlées, de durées ou de niveaux n'est pas une liste de langages.

Profil : `skills.programming_languages` (liste blanche du fichier local, section `skills` du
profil des comptes). Réglages › Profil candidat › Compétences.

## 6. Point 27 — le mois de fin d'études

Audit de tous les lecteurs de `education.graduation_year` / `graduation_month`. Lu avant ce
lot : bloc « Education », listes de dates (`_graduation`), champs « date de diplôme ». Ajouté
(`scraper/apply/planner.py`, `dates.py`) :
- une liste de MOIS hors du bloc « Education » (« Expected graduation month ») : le mois du
  profil ; sans lui, « à toi ». Avant : la question partait au modèle avec l'année seule ;
- le mois où elle peut COMMENCER à plein temps (Jane Street) n'est pas un fait du profil : « à
  toi » ;
- « by June 2028, will you have completed… ? » : la même année, le mois tranche quand la question
  en nomme un et que le profil dit le sien ;
- un champ qui écrit sa forme la reçoit (« MM/YYYY » → « 01/2028 ») ; une date au jour près
  n'est jamais fabriquée ;
- la date de début des études s'écrit avec son mois (`education.start_month`).

Pas touché : un champ `<input type="date">` natif (il veut un jour ; le relevé ne le distingue
pas d'un champ texte). Rien dans la note ne le montre ; à traiter si un formulaire le pose.

## 7. Tests

Rouges d'abord pour chaque point (le banc du point 24 : 47 cas rouges avant le correctif).

| Où | Quoi | Résultat |
|---|---|---|
| `extension/src/page/marks/place.test.mts` | géométrie de l'étiquette | 17 verts |
| `extension/tests/page/marks-labels.spec.ts` | le calque sur un formulaire témoin : fenêtre large, étroite, redimensionnée, texte qui arrive et repart, défilement sans relecture | 6 verts |
| `extension/bench/marks-labels.spec.ts` | 20 vrais formulaires + mode générique × 1440, 1280, 768, 390 px | 84 verts |
| `extension/tests/page/survey-sections.spec.ts` | en-tête de section dans le relevé | 4 verts |
| `scraper/tests/test_copilot_{links,figures,discipline,skills,study_months}.py` | le cerveau, point par point | 66 verts |
| `extension/tests/e2e/` | la vraie extension chargée, un faux Kairo, le vrai cerveau | 61 verts |
| `app/src/lib/__tests__/apply-profile-names.test.mts` | profil : listes de noms | 4 verts |
| Suites entières | scraper (`uv run pytest`), app (`tsc`, `eslint`, 648 tests), extension (`tsc`, 99 tests unitaires, 86 tests de page) | vertes — voir la réserve ci-dessous |

Réserve : dans la suite de page de l'extension, deux tests échouent par intermittence quand toute
la suite tourne en parallèle (`marks.spec.ts` « positionnement regroupé », `agent.spec.ts` « le
clic laisse sa marque »). Ils échouent de la même façon sur `main` sans ce lot (4 passes sur 6,
copie propre de `origin/main`), et passent seuls (10 sur 10) : pas de ce lot, pas corrigés ici.

Balayage des 1 049 libellés réels des fixtures (schémas Greenhouse, relevés, banc) : la règle
« lien / vidéo » n'en retient qu'un (« LinkedIn profile URL », à raison) ; la règle « langages de
programmation », deux (Jane Street, Datadog — à raison ; sur Datadog, les sept langages du profil
présents dans la liste sont cochés, « .net » et « node.js » signalés).

## 8. Gestes pour Cowork

Dans l'ordre. Aucune migration à appliquer.

1. Fusionner la PR #38 (`copilot-r2`) d'abord, si ce n'est pas fait : cette branche se rebase
   dessus (fichiers communs : `apply-profile.ts`, `apply-profile-section.tsx`, `planner.py`,
   `CLAUDE.md`, version de l'extension).
2. Fusionner cette PR, déployer l'app (`./deploy.sh` depuis un worktree propre) : Réglages gagne
   « Autres noms de ton domaine » et « Langages de programmation ».
3. Workers : Railway suit main. Le Mac : mettre à jour le checkout qui sert le worker (il lit
   `apply/answers.md`, qui a changé) puis relancer `com.ben.kairo-copilot-worker`.
4. **Après** l'étape 3 seulement — avant, la liste blanche du profil refuserait la clé et le
   worker du Mac s'arrêterait sur chaque tâche : ajouter au `apply/profile.yaml` de Ben (le sien
   n'a pas encore de section `skills`) :
   ```yaml
   skills:
     programming_languages: [Python, TypeScript, JavaScript, Java, C, C++, SQL, Verilog, Assembly]
   ```
   (La liste est celle de la ligne « Languages » de son CV ; à lui de la confirmer.) Ses
   `education.field_aliases` et `graduation_month` y sont déjà.
5. Extension : `cd extension && npm ci && npm run build`, puis **recharger** l'extension dans
   Chrome (`chrome://extensions` › Kairo › ↻) — relancer Chrome ne suffit pas. Version attendue :
   0.4.1.
6. Mémoire du Projet (`claude/kairo-contexte.md`) : PR fusionnée, app déployée, extension 0.4.1.

## 9. Ce que Ben doit tester

1. **L'étiquette** : relancer le copilote sur un formulaire à libellés longs (Monzo, Datadog,
   Palantir). « À VÉRIFIER » doit se tenir à droite du champ, ou dessous ; aucune ne doit couvrir
   un mot de la page. Réduire la fenêtre : elles passent dessous, puis disparaissent là où il
   n'y a plus de place (le liseré reste). Dire si « pas d'étiquette » te va dans ce cas.
2. **Palantir** : les « Prompts » de la carte vidéo doivent être « à toi », avec la raison — plus
   aucun texte collé.
3. **Discipline** : sur Optiver / IMC / Virtu, « Computer Science » (ton premier autre nom) si la
   liste l'a ; sinon la question t'est posée. Plus jamais « Electrical Engineering ».
4. **Langages** : une liste à cocher de langages doit sortir avec tous les tiens.
5. **Fin d'études** : « January 2028 » partout où un formulaire demande le mois ou la date.
6. **Ta banque de réponses** (`apply/answers.md`) : relis les trois blocs retouchés (why_company,
   project, anything_else) — ce sont tes mots.
7. **À décider** : faut-il aller jusqu'à comparer les chiffres d'un brouillon au texte de ton CV
   (§ 3) ?
