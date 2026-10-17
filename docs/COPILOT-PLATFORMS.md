# COPILOT-PLATFORMS.md — le copilote, plateforme par plateforme (chantier 2)

> Chantier 2 de la décision de Ben du 12/10/2026 : « toutes les plateformes ». Ce document tient
> la mesure du volume réel, l'état de chaque plateforme, les chiffres du banc, et ce qui bloque
> les suivantes. Exploitation : `docs/COPILOT.md`.

## Où vont vraiment les candidatures (mesure du 12/10, lecture seule)

Base de prod, offres notées par au moins un compte, adresse de l'annonce (`opportunity.url`) :

| Adresse de l'annonce | Offres ≥ 75 | Offres ≥ 60 | Offres notées |
|---|---|---|---|
| LinkedIn (agrégateur) | 2 995 | 5 326 | 13 134 |
| Indeed (agrégateur) | 1 040 | 1 745 | 6 144 |
| Sites d'employeurs servis par Greenhouse (Jump, Optiver, Stripe, Jane Street, Coinbase, HRT, Databricks, Pinterest, Datadog…) | ≈ 120 | ≈ 200 | ≈ 1 750 |
| Greenhouse (adresse directe) | 81 | 105 | 1 558 |
| **Lever** | **41** | 44 | 263 |
| Ashby | 17 | 17 | 622 |
| Eightfold (Millennium, `campusjobs.mlp.com`) | 4 | 4 | 4 |
| SmartRecruiters | 2 | 5 | 44 |
| Workday, iCIMS, Oracle, SuccessFactors, Teamtailor, Workable, Personio (adresse directe) | 0 | 0 | 0 |

Candidatures existantes (25) : Greenhouse 16 (dont Pinterest 12), Eightfold 4 (Millennium), Indeed 3, LinkedIn 2.

Ce que ça dit :
- **Hors agrégateurs, Greenhouse puis Lever puis Ashby** portent presque tout. Lever et Ashby sont faits (ci-dessous).
- **93 % des offres bien notées sont des pages LinkedIn ou Indeed** : la plateforme d'arrivée ne se lit
  pas dans leur adresse. Mesure du 07/10 sur 19 offres Indeed (`docs/copilot-s1/mesure-linkedin-indeed.md`) :
  13 portails maison (Amazon, Apple, Google, Meta…), 3 Workday, 1 Oracle, 1 Lever. LinkedIn : non
  mesurable (ses conditions l'interdisent). C'est le **mode générique** et **Workday** qui ouvriront
  ce volume-là, pas un adaptateur de plus parmi les petits.

## État par plateforme

| Plateforme | Reconnue (étiquette) | Remplie par le copilote | Banc (vrais formulaires publics) | Ce qui manque |
|---|---|---|---|---|
| Greenhouse (+ pages d'employeurs, Jane Street) | oui | **oui** | 14 formulaires, 196 / 196 contrôles justes | — |
| **Lever** | oui | **oui** (12/10) | **3 formulaires, 34 / 34 contrôles justes**, 0 écriture ratée | voir « Lever » |
| **Ashby** | oui | **oui** (13/10) | **3 formulaires, 18 / 18 contrôles justes**, 0 écriture ratée | lieu à suggestions, sélecteur de date et choix multiples en cases : relevés, laissés à la personne — voir « Ashby » |
| Workday | oui | **non, et pas de mode générique** (17/10, `NOT_FILLED`) : la file dit « pas encore pris en charge, à remplir toi-même », le panneau le dit dès l'ouverture (et sur un onglet Workday sans rattachement), avec la connexion à faire par la personne | 0 | plusieurs étapes derrière un compte par employeur. Jamais de création de compte à la place de la personne. Aucun formulaire public à enregistrer au-delà de la première page : plan et décisions dans `docs/copilot-s5/WORKDAY.md` |
| Eightfold | oui : par la SOURCE de l'offre (`ats:eightfold:…`, 13/10), sinon l'hôte `eightfold.ai` | non (mode générique après connexion) | 0 — derrière un compte candidat, non enregistrable | la personne se connecte elle-même ; mur de connexion et « crée ton profil » reconnus sur un portail fictif seulement — voir « Sites à compte candidat » |
| SmartRecruiters | oui | non | 0 | composants à DOM fantôme, formulaire derrière DataDome (constat de la spec) |
| iCIMS, Oracle, SuccessFactors, Teamtailor, Workable, Personio | oui | non | 0 | volume mesuré nul en adresse directe ; à faire après le mode générique |
| Formulaire inconnu (portail maison, ou la page où mène le « Postuler » d'un agrégateur) | — | **oui, périmètre réduit** (12/10) | un formulaire fictif, de bout en bout ; aucun vrai portail enregistré | mesure sur de vrais portails (objectif de la spec : ≥ 60 % sur 10) ; plusieurs étapes |

« Reconnue » = `platformOf(url)` (`app/src/lib/ats.ts`) sait nommer la plateforme. « Remplie » =
`postingOf(url)` sait rattacher l'adresse à UNE annonce (hôte exact, chemin entier) et un
adaptateur de l'extension relève et remplit son formulaire.

## Lever (12/10)

Règles du banc, tenues sur les trois formulaires (Palantir, Spotify, Qonto — enregistrés vides,
rejoués hors ligne, vraie extension, vrai cerveau, profil fictif) : 0 valeur fausse dans un champ
sûr, 0 écriture ratée, aucune case de consentement cochée, aucun événement sur le bouton final
(`#btn-submit`) ni sur le hCaptcha.

| Formulaire | Questions relevées | Demandées par le dossier | Justes du premier coup | Laissées à la personne |
|---|---|---|---|---|
| Palantir — Software Engineer, Internship | 38 | 15 | 15 | 23 |
| Spotify — RecSys 2026, Intern | 23 | 10 | 10 | 6 |
| Qonto — Analytics Engineer | 16 | 9 | 9 | 7 |
| **Total** | **77** | **34** | **34 (100 %)** | **36** |

(Quand tout le projet de bout en bout tourne à la suite, le banc compte 33 / 33 : un champ — sans doute la ville, écrite en dernier après l'attente des suggestions — n'est pas encore compté quand il lit la page. Écart de mesure, pas expliqué avec certitude.)

Ces chiffres sont **sans modèle** (le banc n'appelle jamais d'IA) et avec un profil fictif qui n'a
ni pays de poste ni expériences : les 36 questions laissées sont des listes au jugement
(« Which office… », « How did you hear… »), des réponses ouvertes, le droit au travail faute de
pays connu, les pronoms, les consentements. En vrai, depuis le 13/10 : une liste dont le profil
porte le fait est lue par le modèle dans ses mots (« à vérifier », le fait brut à côté) ; les
autres sont posées à la personne, jamais devinées — et retenues si elle le demande
(`docs/copilot-q/RAPPORT.md`).

Ce qui a été appris sur de vrais formulaires, et corrigé pour toutes les plateformes :
- **Une réponse aurait été écrite dans le mauvais champ** : une question de l'employeur
  (`cards[…][field1]`) était rattachée à la zone « Additional information ». Cause : le nom du champ
  était rogné de son crochet final. Reproduit par un test rouge, corrigé (`apply/copilot.py`).
- **« Full name »** : un seul champ pour le nom entier (Greenhouse en a deux). Règle écrite : prénom
  puis nom du profil ; une partie manque, rien n'est écrit à moitié.
- **Cases du même nom sans `fieldset`** : c'est une question à choix multiple, pas N cases isolées.
- **La ville** : chez Lever c'est un champ qui cherche, n'accepte qu'une suggestion choisie et se
  vide sinon. Pilote dédié (`drivers/lever_location.ts`) : il tape, attend, prend la première
  suggestion qui porte CE nom de ville ; la réponse reste « à vérifier ». **Limite du banc** :
  l'adresse des suggestions refuse un robot qui se déclare (403) ; rien n'en est enregistré, le
  rejeu y répond par une liste fabriquée (`bench/replay.ts`). Ce pilote n'a donc pas été vu face
  aux vraies suggestions : premier essai réel à faire par Ben.
- Le CV déposé part aussitôt à l'analyse de Lever, qui peut pré-remplir des champs : le copilote
  n'écrase pas ce que la page montre déjà (règle existante).

## Ashby (13/10)

**Décision de Ben du 12/10 (explicite, verrouillée)** : enregistrer les formulaires publics d'Ashby
pour le banc, MALGRÉ son `robots.txt`. La page publique de candidature d'Ashby n'a pas de formulaire
dans son HTML : elle le lit par deux appels `POST` à `/api/non-user-graphql`
(`ApiOrganizationFromHostedJobsPageName`, `ApiJobPosting`), chemin que le `robots.txt` d'Ashby
interdit aux robots. Conditions posées par Ben, tenues DANS le code de l'enregistreur
(`extension/bench/record.mjs`, en-tête) et éprouvées (`bench/smoke.spec.ts`) :

- formulaires publics seulement (la page que tout visiteur ouvre, sans compte) ;
- ces deux lectures et rien d'autre : tout autre appel non-GET reste coupé — y compris les
  suggestions de lieu que la page demande dès l'affichage ; le corps des requêtes n'est pas gardé ;
- navigateur identifié (`kairo-bench/1.0 (+https://kairocareer.app; banc de tests, lecture seule)`),
  jamais déguisé ; un défi anti-robot arrête l'enregistrement, il n'est jamais contourné ;
- débit faible : rien n'est tapé ni cliqué, 3 s entre deux pages, 40 par 24 h. Le 13/10 : 5 pages
  d'Ashby chargées en tout (1 de reconnaissance, 4 enregistrements pour 3 formulaires).

Cette exception ne vaut que pour Ashby. Partout ailleurs le banc ne fait que des `GET` et
respecte les `robots.txt`.

Règles du banc, tenues sur les trois formulaires (Mistral AI, OpenAI, Perplexity — enregistrés
vides, rejoués hors ligne avec la vraie extension et le vrai cerveau, profil fictif « Ada Martin ») :

| | Résultat |
|---|---|
| Contrôles demandés par le dossier, justes du premier coup | **18 / 18** |
| Valeur fausse dans un champ « sûr » | 0 |
| Écriture ratée | 0 |
| Événement sur le bouton final (`Submit Application`) | 0 |
| Case cochée par le copilote | 0 |
| Questions relevées / laissées à la personne | 35 / 17 |

Ce que le copilote y remplit : le nom (UN champ « Name » : prénom et nom), l'e-mail, le téléphone,
le CV, les liens (LinkedIn, GitHub…), les textes courts que le profil connaît, les boutons radio,
et les **Oui / Non** d'Ashby. Ceux-ci ne sont pas des boutons radio mais deux boutons bascule
(`aria-pressed`) : c'est la SEULE forme où le copilote actionne un bouton, et la reconnaissance est
étroite (`extension/src/page/drivers/toggle_pair.ts`) — exactement deux bascules, hors de tout
formulaire qu'elles pourraient envoyer ; trois boutons, des boutons ordinaires ou une paire dans un
`<form>` ne sont jamais cliqués (`tests/page/toggle.spec.ts`).

Ce qu'il laisse à la personne, en le disant (« Kairo ne sait pas encore écrire dans ce champ ») :
le **lieu à suggestions**, le **sélecteur de date**, les **choix multiples en cases** (chaque case
y est lue comme une case isolée), les textes libres sans bloc de réponse, et le dépôt « Autofill
from resume » en tête de page, jamais touché (ce n'est pas le champ CV : il envoie le fichier à
l'analyse d'Ashby).

**À savoir avant de l'ouvrir à tous** :

- **Ashby enregistre chaque réponse côté serveur dès la saisie** (`ApiSetFormValue`), avant tout
  clic sur « Submit ». C'est la page qui le fait — pareil quand la personne tape elle-même — mais
  cela veut dire qu'une réponse « à vérifier » écrite par le copilote part chez Ashby comme
  brouillon avant d'être relue. Je ne sais pas si un employeur voit un brouillon non envoyé. Si
  Ben préfère qu'aucun incertain ne s'écrive sur Ashby avant relecture, le coupe-circuit existe :
  `marksDisabled: ["ashby"]` dans `COPILOT_CONFIG` (`app/src/lib/copilot-server.ts` ; les incertains
  restent proposés dans le panneau, écrits au clic). Décision de Ben.
- Ashby est une application à page unique : Kairo ouvre directement `…/application`. Si la personne
  arrive sur l'onglet « Overview » d'une annonce et clique « Application » sans recharger, le
  copilote ne voit pas le formulaire arriver — recharger la page suffit. À corriger.
- La casse de l'organisation est gardée dans l'adresse (`OpenAI`), l'identité de l'annonce est en
  minuscules ; une adresse reconstruite depuis la seule référence est donc en minuscules — non
  vérifié qu'Ashby l'accepte dans tous les cas.
- Le banc ne fabrique aucune réponse d'Ashby : ce que la page envoie pendant le remplissage
  (brouillon, demande de dépôt du fichier) est coupé, rien ne sort. Le dépôt réel du CV n'est donc
  éprouvé que jusqu'au champ, pas jusqu'au serveur.

## Sites à compte candidat : connexion, « crée ton profil » (13/10)

Test réel du 13/10 (Millennium, Eightfold sur `campusjobs.mlp.com`) : « Postuler » mène à un mur
de connexion, puis à « Créez votre profil » (nom, Enregistrer), puis au formulaire. Règle de
toujours (spec § 1) : le copilote ne crée jamais de compte, ne tape jamais de mot de passe.

- **Avant de partir** : `platformOfOffer` (`app/src/lib/ats.ts`) lit la plateforme dans la source
  de l'offre, puis dans son adresse. Eightfold, Workday, Oracle (`loginFirst`) : la file dit
  « connexion requise » (Eightfold : « puis 1 clic de toi » ; Workday : « pas encore pris en
  charge, à remplir toi-même »), la fiche aussi. C'est une
  étiquette : elle n'ouvre aucun droit, le périmètre se décide toujours sur la page.
- **Sur la page** (mode générique, donc après le oui de la personne pour ce site —
  `extension/src/page/adapters/generic.ts`) : une page de connexion (mot de passe visible, ou
  identifiant à côté d'un bouton qui connecte) → `blocked` / `login_required`. Rien n'y est
  relevé, écrit ni cliqué ; l'agent l'observe, et reprend seul quand elle laisse place à la suite.
  Un simple lien « Sign in » d'en-tête n'est pas un mur.
- **« Crée ton profil »** : un petit formulaire qui demande le nom, sous un titre qui le dit. Le
  nom est prérempli (« à vérifier ») ; son bouton reste à la personne, et son clic n'est pas pris
  pour l'envoi de la candidature.

Éprouvé de bout en bout (`extension/tests/e2e/login-wall.spec.ts` : vraie extension, vrai
cerveau) sur un portail FICTIF à page unique. **Pas vu face au vrai Eightfold** (derrière un
compte : rien n'est enregistrable) : premier essai réel à faire par Ben. Limites : écrans hors
d'un `<form>` non vus par le mode générique ; après une connexion qui passe par un autre site
(Google), l'accès à l'onglet est perdu — la personne reclique l'icône Kairo, le panneau le dit.

## Une seule table des plateformes

`app/src/lib/ats.ts` (app + extension) et son miroir `scraper/apply/ats.py` (worker) lisent les
mêmes cas (`app/src/lib/fixtures/ats-vectors.json`) : une adresse rattachée par l'extension l'est
aussi par le worker. La session « sources » tient de son côté la clé d'annonce du catalogue
(`kairo_url_key`, migration 096) et un registre entreprise → plateforme : **trois lectures d'une
adresse, à réunir en une** quand les deux branches seront dans main. Rien n'a été copié de la sienne.

## Mode générique : qui a le droit de recevoir un dossier (12/10, fait)

Sur une plateforme connue, l'adresse désigne l'annonce : un document ne sert que le remplissage
de SON annonce. Sur un site inconnu — ou après un « Postuler » de LinkedIn qui mène n'importe où —
aucune adresse ne prouve rien. Ce qui est à protéger : les réponses du dossier et le CV, qu'une page
qui n'est pas le formulaire ne doit jamais recevoir.

Règles (toutes dans `extension/src/background/binding.ts`, module pur, et éprouvées là) :

1. **Seulement pour une candidature dont Kairo ne connaît pas la plateforme** (référence d'annonce
   nulle côté serveur). Une candidature Greenhouse ou Lever ne se remplit jamais ailleurs que sur
   son annonce : le mode générique ne lui ouvre rien.
2. **Seulement dans l'onglet que Kairo a ouvert pour CE remplissage** (clic sur « Candidater avec
   le copilote »). Un autre onglet, même sur le même site : rien.
3. **Seulement après un oui de la personne pour CE site** : elle clique l'icône (c'est ce clic qui
   donne à l'extension l'accès à l'onglet — elle n'a aucun droit permanent hors des plateformes
   déclarées), le panneau nomme le site et la candidature, elle confirme. Le oui vaut pour ce site
   (même origine), dans cet onglet, pour ce remplissage ; un autre site redemande.
4. **Document principal seulement**, en https. Jamais un cadre.
5. **Périmètre réduit** : identité, coordonnées, études, CV, liens — rien d'autre. Le droit au
   travail, les questions démographiques, les consentements, les réponses rédigées et les choix
   au jugement restent à la personne, et le modèle n'est pas appelé. Tout ce qui est écrit est
   « à vérifier » : sur un formulaire inconnu, un libellé peut tromper (« Name » d'un contact
   d'urgence).
6. Les interdits de toujours tiennent : jamais le bouton final, jamais un mot de passe, un champ
   de paiement, un captcha ; jamais une valeur inventée.

7. **Jamais sur LinkedIn ni Indeed** : le copilote n'y pose aucun script, n'y lit et n'y écrit rien
   (leurs conditions interdisent d'y automatiser quoi que ce soit). Le panneau dit d'aller d'abord
   sur le site de l'employeur.

Éprouvé de bout en bout (`extension/tests/e2e/generic.spec.ts` : vraie extension, vrai cerveau, un
portail fictif) : avant le oui, aucun champ écrit et aucun relevé parti ; après, prénom, nom, e-mail,
école, LinkedIn et CV écrits, tous « à vérifier » ; droit au travail, liste au jugement, réponse
rédigée, case de consentement et « Emergency contact name » laissés à la personne avec leur
raison ; aucun événement sur le bouton final ; un autre site dans le même onglet redemande.
Contre-épreuve : la règle du oui retirée, les deux essais rougissent.

Dans l'app : « Candidater avec le copilote » est proposé sur toute offre qui a une adresse https ;
pour une plateforme inconnue, la fiche dit quoi faire (« va jusqu'au formulaire, puis clique
l'icône Kairo »). Si la page confirmée est un formulaire Greenhouse ou Lever (cas d'un « Postuler »
de LinkedIn), c'est l'adaptateur de cette plateforme qui sert, périmètre entier, et le dossier
est désormais celui de CETTE annonce.

### Revue de sécurité indépendante (12/10) — six constats, tous corrigés avant toute mise en ligne

Une seconde lecture, faite sans connaître les conclusions de la session, a cherché à casser ces
règles. Elle a trouvé de vrais défauts ; chacun a d'abord été reproduit par un test rouge.

| # | Gravité | Ce qui n'allait pas | Correction |
|---|---|---|---|
| 1 | haute | Le worker décidait du périmètre d'après l'adresse de l'OFFRE : une offre à l'adresse piégée (`…?greenhouse.io/_x/jobs/1`), que l'app ne lisait pas comme Greenhouse, recevait le périmètre entier — modèle compris — sur la page confirmée | c'est la PAGE qui décide (`_form_of`, `_page`) : périmètre entier seulement si l'adresse de l'onglet est elle-même une annonce reconnue ; un remplissage « inconnu » n'a jamais plus que le périmètre réduit |
| 2 | moyenne | L'onglet gardait « aucune annonce » même après que le dossier était devenu celui d'une annonce Greenhouse : un autre site pouvait encore être confirmé | le rattachement est remis d'accord avec le serveur avant tout oui et à chaque document admis (`refreshed`, `freshBinding`) ; serveur injoignable : rien ne se confirme |
| 3 | moyenne | Le dossier d'un formulaire inconnu suivait la candidature d'un site à l'autre : une réponse saisie sur le premier s'écrivait sur le second | un dossier par candidature ET par site (`_carried`) ; celui d'avant est gardé à part ; et ce que la personne tape hors périmètre sur un site inconnu ne remonte plus à Kairo |
| 4 | basse | `www.linkedin.com.` (point final) n'était pas reconnu comme un agrégateur | nom d'hôte normalisé ; liens courts et `indeed.jobs` ajoutés |
| 5 | basse | Le oui ne portait pas le site que la carte montrait | le oui porte ce site ; s'il a changé entre-temps, refus |
| 6 | basse | La lecture Python d'une adresse était plus large que celle du navigateur (`\@`, lettres Unicode) | lecture stricte des deux côtés, cas ajoutés au fichier partagé |

Limites connues, laissées : le oui vaut pour une origine entière (sur un hôte partagé comme un
service de formulaires, un autre formulaire du même hôte dans le même onglet est admis — périmètre
réduit seulement) ; un champ « piège à robots » masqué par une taille d'un pixel peut être rempli
comme un champ d'identité.

Ce que ça n'empêche pas, et qui est assumé : la personne peut confirmer un site qui n'est pas celui
de l'employeur (hameçonnage). Elle y verrait écrits son nom, ses coordonnées et son CV — ce
qu'elle y aurait tapé elle-même —, jamais ses réponses sensibles.

## Ce que la file « À envoyer » en dit à la personne

La file du Pipeline (chantier 3, `docs/COPILOT.md`) nomme chaque candidature d'après ce tableau
(depuis le 13/10 l'ORDRE est la note puis l'échéance, et la plateforme se lit d'abord dans la
source de l'offre) :
« rempli en entier » pour une plateforme de `FILLED_BY_COPILOT` (Greenhouse, Lever), « l'essentiel
seulement » pour tout autre formulaire (mode générique), « passe par le site de l'employeur » pour
LinkedIn et Indeed. Une plateforme reconnue mais pas encore remplie en entier (Workday, SmartRecruiters…)
est nommée, sans rien promettre de plus que le mode générique. La table des agrégateurs est
désormais unique (`aggregatorOf`, `app/src/lib/ats.ts`), partagée par l'app et l'extension.

## Suite du chantier 2 (pas fait)

1. **Mesurer le mode générique sur de vrais portails** : aucun n'est enregistré au banc (ils sont
   presque tous des applications qui chargent leur formulaire par des appels que le banc ne rejoue
   pas). Limites connues : un champ sans `name` ni `id` n'est pas relevé ; pas de pilote pour les
   listes « maison » d'un site inconnu (elles restent « à toi »).
2. **Plusieurs étapes** : fait pour le socle commun (mode générique, Lever) — chaque étape est
   relevée et remplie quand LA PERSONNE avance ; le copilote ne clique jamais « Next » ni aucun
   bouton ; un bouton d'envoi qui ne fait qu'avancer n'est pas pris pour l'envoi ; il s'arrête
   avant le bouton final. Éprouvé sur un portail fictif à trois étapes
   (`tests/e2e/generic.spec.ts`). **Oracle** : derrière un compte par employeur, aucun vrai
   formulaire enregistré ; il passe par le mode générique, périmètre réduit, non mesuré.
   **Workday** : plus de mode générique depuis le test du 17/10 (formulaire en étapes, listes
   maison) — « pas encore pris en charge » partout (`NOT_FILLED`, `app/src/lib/ats.ts`) en
   attendant son adaptateur (`docs/copilot-s5/WORKDAY.md`).
3. **Ashby** : fait le 13/10 (voir « Ashby »). **Eightfold** : reconnu par la source, connexion
   et profil gérés (13/10) ; son formulaire, lui, reste au mode générique — un adaptateur
   demande de le voir après connexion. Puis le reste par volume.
4. Migration à prévoir quand une plateforme hors de la liste sera remplie : la contrainte
   `copilot_run.provider` (080) n'admet que greenhouse, lever, ashby, workday, smartrecruiters, generic.
