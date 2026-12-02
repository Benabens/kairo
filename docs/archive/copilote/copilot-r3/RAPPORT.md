# Copilote — points 23 à 27 du test réel (13/10/2026 au soir)

Branche `copilot-r3`, PR #39, rebasée le 13/10 au soir sur `main` après la fusion de la #38, puis **fusionnée le 13/10 au soir** (main `937e5c5`).
Décisions de Ben du 13/10 au soir, reportées plus bas : pas d'étiquette quand il n'y a pas la
place — d'accord ; chiffres d'un brouillon contre le CV — on garde la règle actuelle, le reste
est le ticket #40. Source : le brief de Cowork du 13/10 au soir et la note du test réel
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
  vrai — un champ incertain reste écrit avec sa marque. Mieux vaut le liseré seul qu'une question
  illisible : confirmé par Ben le 13/10 au soir.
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

Captures avant / après (mêmes champs marqués), `docs/copilot-r3/captures/` : Greenhouse (Monzo,
1440 et 1280 px ; Datadog, 390 px), Lever (Palantir, 768 px), Ashby (OpenAI, 1280 px) — de vrais
formulaires enregistrés du banc. Hors plateforme (`generique-temoin-*`, 1280 et 390 px) : le
formulaire témoin à libellés longs de `tests/page/marks-labels.spec.ts` ; le formulaire inconnu
du banc, lui, a des libellés courts et passait déjà.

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
Étroit exprès : « your experience with video editing », une question qui cite une adresse, un
service cité comme provenance (« LinkedIn, YouTube… ») restent ordinaires. Deux forces de preuve :
le LIBELLÉ du champ et le TITRE de sa section valent pour tout ce qui pourrait y entrer ; l'AIDE
d'une question et l'EXPLICATION sous un titre parlent souvent d'un lien sans en demander (« we
will send you a link ») — elles n'écartent qu'un texte rédigé, jamais un fait du profil. Quand la
règle s'applique à tort, elle demande : elle n'écrit rien.

**Les chiffres** (`scraper/apply/figures.py`) :
- l'adaptation d'un brouillon par le modèle est jetée si elle contient un nombre qui n'est ni
  dans le brouillon ni dans l'offre (la consigne l'interdisait ; c'est maintenant vérifié) ;
- un brouillon dit quels chiffres il cite, hors ceux du profil : « Il cite des chiffres (35,
  37k, 160+) : vérifie qu'ils sont toujours ceux de ton CV. »
- `apply/answers.md` (la banque du compte de Ben) relue contre le CV en vigueur : « 16,000+ »,
  « 35 career boards », « Indeed/LinkedIn », « 37k lines » retirés ; camp d'été à 80 enfants et 15
  animateurs (elle disait 100 et 20). **À valider par Ben** : ce sont ses mots.

**Ce qui n'est PAS tenu, et pourquoi.** « Ne citer que des chiffres du CV en vigueur » n'est pas
vérifié par le code : il n'a du CV que le PDF, et le worker du copilote n'ouvre pas les documents
d'un compte (règle posée par la PR #38). Un brouillon périmé serait donc encore écrit dans la
page — « à vérifier », avec ses chiffres nommés, comme il était déjà « à valider » le 13/10.
**Décision de Ben (13/10 au soir) : on garde la règle actuelle** — le modèle n'ajoute aucun
nombre, le brouillon nomme ses chiffres — et le reste est ouvert en ticket :
[#40](https://github.com/Benabens/kairo/issues/40). Les trois issues qui étaient sur la table :
- (a) extraire le texte du CV au dépôt (Réglages › Documents), le garder à côté du profil, et
  refuser tout chiffre qui n'y est pas : un petit chantier à part, après la fusion de la #38 ;
- (b) en rester là : le brouillon nomme ses chiffres, la personne les vérifie ;
- (c) le repli sûr, tout de suite : ne PAS écrire un brouillon qui cite un chiffre que le profil
  ne confirme pas (la question devient « à toi », le brouillon reste lisible dans la raison).
  Coût : presque tous les brouillons chiffrés ne seraient plus préremplis.

## 4. Point 25 — la discipline

`scraper/apply/fill.py` : `education.field` sort de `_FACTS` (ce qu'un modèle peut lire). Dans le
bloc « Education » de Greenhouse comme sur une liste ordinaire : la discipline du profil, puis
ses autres noms déclarés (`education.field_aliases`) dans l'ordre où la personne les a écrits ;
aucun n'est une option → « à toi », avec la raison (ses noms essayés, et où en ajouter). Une
option qui CONTIENT sa discipline n'est pas sa discipline (« Electrical Engineering and
Communication Systems ») : égalité ou mêmes mots, rien d'autre. Une lecture du modèle posée par
un dossier d'avant ne revient pas, sauf si elle l'a validée.

**Remplace**, pour la discipline seulement, la décision du 13/10 au matin (« le modèle dit un
fait du profil dans les mots d'une liste » — l'exemple était justement la discipline). Les tests
qui portaient l'ancienne décision suivent la nouvelle.

Réglages › Profil candidat › Études : « Autres noms de ton domaine » (tous les comptes ; le
propriétaire garde son fichier).

## 5. Point 26 — les langages de programmation

`scraper/apply/skills.py`, sans modèle. Une option compte quand elle n'est faite QUE de langages
(« C / C++ », « JS / TS », « Python 3 », « Java or Kotlin ») : « Java » n'est pas « JavaScript »,
« C » ni « C++ » ni « C# » ; une phrase qui en cite un (« I have no experience in Python »), un
niveau (« Python (advanced) ») ou un mot qui y ressemble (« C-level », « Ruby on Rails ») n'est
jamais cochée. Une envie (« which would you like to learn? ») n'est pas une question de profil.
- choix multiple : toutes les options qui nomment un de ses langages ; « à vérifier » si une
  option cochée en nomme aussi un autre (« Java or Kotlin ») ou si la liste propose autre chose
  que des langages (« Excel ») ;
- champ libre : sa liste, telle qu'elle l'a écrite ;
- un seul demandé (choix unique, « ton plus fort », « ton préféré », liste ou champ libre) : « à
  toi », toujours — une préférence n'est pas un fait du profil ; la raison nomme les siens ;
- pas de langage dans le profil → la question est posée, et dit où les écrire.
Une liste de langues parlées, de durées ou de niveaux n'est pas une liste de langages.

Profil : `skills.programming_languages` (liste blanche du fichier local, section `skills` du
profil des comptes). Réglages › Profil candidat › Compétences.

## 6. Point 27 — le mois de fin d'études

Audit de tous les lecteurs de `education.graduation_year` / `graduation_month`. Lu avant ce
lot : bloc « Education », listes de dates (`_graduation`), champs « date de diplôme ». Ajouté
(`scraper/apply/planner.py`, `dates.py`) :
- une liste de MOIS hors du bloc « Education » (« Expected graduation month ») : le mois du
  profil ; sans lui, « à toi ». Seulement quand le libellé dit sans équivoque le début ou la fin
  des ÉTUDES (« Undergraduate start month » n'est pas un mois de diplôme, « start month for the
  Graduate Scheme » n'est pas un mois d'études) ;
- **une liste de dates qui n'a pas la sienne** (« December 2027 / June 2028 / December 2028 »
  pour un diplôme en janvier 2028) : « à toi ». Avant, la question partait au modèle avec l'année
  seule, qui rendait « June 2028 » — le constat de la note, par un autre chemin. Les dates de ses
  études sortent de ce qu'un modèle peut lire : une date se cherche par le calcul, ou se demande ;
- le mois où elle peut COMMENCER à plein temps (Jane Street) n'est pas un fait du profil : « à
  toi » ;
- « by June 2028, will you have completed… ? » : la même année, le mois tranche quand la question
  en nomme un et que le profil dit le sien ;
- un champ qui écrit sa forme la reçoit (« MM/YYYY » → « 01/2028 », « (Month, Year) » →
  « January 2028 ») ; une date au jour près n'est jamais fabriquée ;
- la date de début des études s'écrit avec son mois (`education.start_month`).

Au-delà de la demande stricte, mais du même audit : la date de début des études, « by June
2028 », les formes « MM/YYYY ».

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
| `scraper/tests/test_copilot_{links,figures,discipline,skills,study_months}.py` | le cerveau, point par point | 85 verts (et 41 sous-cas) |
| `extension/tests/e2e/` | la vraie extension chargée, un faux Kairo, le vrai cerveau | 61 verts |
| `app/src/lib/__tests__/apply-profile-names.test.mts` | profil : listes de noms | 4 verts |
| Suites entières, rejouées après le rebase sur la #38 | scraper (`ruff`, 1 604 tests ; les tests SQL sautés en local : aucune migration), app (`tsc`, `eslint`, 687 tests, `next build`), extension (`tsc`, 111 tests unitaires, 87 tests de page, 180 au banc) | vertes — voir la réserve ci-dessous |

Réserve : dans la suite de page de l'extension, deux tests échouent par intermittence quand toute
la suite tourne en parallèle (`marks.spec.ts` « positionnement regroupé », `agent.spec.ts` « le
clic laisse sa marque »). Ils échouent de la même façon sur `main` sans ce lot (4 passes sur 6,
copie propre de `origin/main`), et passent seuls (10 sur 10) : pas de ce lot, pas corrigés ici.

Essais de bout en bout (vraie extension, vrai cerveau) : 61 verts sur deux passes ; sur la
troisième, lancée pendant d'autres tâches, un témoin Greenhouse a expiré (« no_form ») et le
seuil du banc avec lui — le défaut de charge déjà connu. Rejoués seuls : 23 sur 23, et le banc
rend exactement les chiffres de `main` (Greenhouse 188 / 188 contrôles justes sur 14 formulaires,
Lever 34 / 34, Ashby 18 / 18 ; autant de questions laissées à la personne) : avec le profil
fictif du banc, ce lot n'écrit ni un champ de plus ni un de moins.

Balayage des 1 049 libellés réels des fixtures (schémas Greenhouse, relevés, banc) : la règle
« lien / vidéo » n'en retient qu'un (« LinkedIn profile URL », à raison) ; la règle « langages de
programmation », deux (Jane Street, Datadog — à raison ; sur Datadog, les sept langages du profil
présents dans la liste sont cochés, « .net » et « node.js » signalés).

### Après le rebase sur la #38

Trois arrêts, résolus en gardant les deux lots (profil candidat et Réglages, planificateur,
version de l'extension). Une interaction réelle entre les deux lots, trouvée en la cherchant et
reproduite par un test : sur une liste qui mêle langues parlées et langages (« English, French,
Python, Java »), la règle des langages REMPLAÇAIT la réponse de celle des langues parlées de la
#38. Corrigé : ce module ne complète que les questions restées sans réponse. L'aide « liste de
mots » de la #38 et celle de ce lot étaient identiques : une seule reste. Réglages revu à
l'écran avec les champs des deux lots (1440 et 390 px, aucune erreur de console).

### Relecture en deux axes (avant la PR, puis sur elle)

Deux relecteurs séparés, l'un sur les standards du dépôt, l'autre sur la conformité au brief ;
chaque constat a été reproduit par un test avant d'être corrigé.

| Constat | Suite |
|---|---|
| Le relevé pouvait reprendre, comme « explication » d'une section, ce qu'un bloc voisin AFFICHE (valeur d'une liste « maison », nom de fichier) | corrigé : tout bloc qui est ou porte une partie de formulaire est exclu |
| Une liste de dates sans le mois du profil partait au modèle avec l'année seule (« June 2028 ») | corrigé : « à toi » ; les dates d'études ne sont plus lues par un modèle |
| « Undergraduate start month », « start month for the Graduate Scheme » recevaient le mois de FIN, sûr | corrigé : début ou fin des études, sans équivoque, sinon rien |
| Un e-mail vidé parce que son aide parlait d'« un lien » ; un prénom vidé sous une section dont l'explication parlait d'une vidéo | corrigé : deux forces de preuve (§ 3) |
| « I have no experience in Python or Java » cochée ; « C-level » pris pour C ; « ton plus fort langage » rempli des neuf | corrigé : une option n'est faite QUE de langages ; un seul demandé = « à toi » |
| Le seul langage commun proposé sur un choix unique | corrigé : « à toi » (une préférence n'est pas un fait) |
| « Electrical Engineering and Communication Systems » choisie parce qu'elle contient la discipline | corrigé : égalité seulement |
| La coche d'un champ relu cherchait la place d'une étiquette de texte | corrigé : elle se pose à sa taille |
| Une valeur écrite à la main vidée par le dernier passage | pas un défaut dans le parcours réel (elle y arrive marquée comme la sienne) ; test ajouté, gardes alignées |
| Les chiffres d'un brouillon ne sont pas comparés au CV | non corrigé : règle actuelle gardée sur décision de Ben, suite dans le ticket #40 |

## 8. Gestes pour Cowork

Dans l'ordre. Aucune migration à appliquer.

1. ~~Fusionner la PR #38 d'abord~~ — fait le 13/10 au soir ; cette branche est rebasée dessus
   (trois arrêts, résolus en gardant les deux lots : profil candidat et Réglages, planificateur,
   version de l'extension — 0.4.1, après la 0.4.0 de la #38).
2. ~~Fusionner cette PR~~ (fait le 13/10 au soir) ; déployer l'app (`./deploy.sh` depuis un worktree propre) : Réglages gagne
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
   n'y a plus de place (le liseré reste).
2. **Palantir** : les « Prompts » de la carte vidéo doivent être « à toi », avec la raison — plus
   aucun texte collé.
3. **Discipline** : sur Optiver / IMC / Virtu, « Computer Science » (ton premier autre nom) si la
   liste l'a ; sinon la question t'est posée. Plus jamais « Electrical Engineering ».
4. **Langages** : une liste à cocher de langages doit sortir avec tous les tiens.
5. **Fin d'études** : « January 2028 » partout où un formulaire demande le mois ou la date.
6. **Ta banque de réponses** (`apply/answers.md`) : relis les trois blocs retouchés (why_company,
   project, anything_else) — ce sont tes mots.
