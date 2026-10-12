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
- **Hors agrégateurs, Greenhouse puis Lever puis Ashby** portent presque tout. Lever est fait (ci-dessous).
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
| Ashby | oui | non | 0 | son formulaire se charge par un appel `POST` à une adresse que son `robots.txt` interdit (`/api/`) : le banc, qui ne fait que des `GET` et respecte les robots, ne peut pas l'enregistrer. Décision de Ben : autoriser cet appel de lecture dans l'enregistreur, ou enregistrer 3 formulaires à la main |
| Workday | oui | non | 0 | plusieurs étapes derrière un compte par employeur. Jamais de création de compte à la place de la personne : elle se connecte, le copilote suit les étapes. Aucun formulaire public à enregistrer au-delà de la première page |
| Eightfold | oui (hôte `eightfold.ai`) | non | 0 | les domaines d'employeurs (`campusjobs.mlp.com`) ne se reconnaissent pas à l'hôte : c'est le registre de la session « sources » qui le sait |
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
pays connu, les pronoms, les consentements. En vrai, le modèle propose sur les listes comme pour
Greenhouse (« à vérifier », avec sa raison).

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

La file du Pipeline (chantier 3, `docs/COPILOT.md`) range chaque candidature d'après ce tableau :
« rempli en entier » pour une plateforme de `FILLED_BY_COPILOT` (Greenhouse, Lever), « l'essentiel
seulement » pour tout autre formulaire (mode générique), « passe par le site de l'employeur » pour
LinkedIn et Indeed. Une plateforme reconnue mais pas encore remplie en entier (Ashby, Workday…)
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
   (`tests/e2e/generic.spec.ts`). **Workday et Oracle** : derrière un compte par employeur, donc
   aucun vrai formulaire enregistré ; ils passent aujourd'hui par le mode générique, périmètre
   réduit, non mesurés.
3. **Ashby** dès que la question de l'enregistrement est tranchée, puis **Eightfold** avec le registre
   de « sources », puis le reste par volume.
4. Migration à prévoir quand une plateforme hors de la liste sera remplie : la contrainte
   `copilot_run.provider` (080) n'admet que greenhouse, lever, ashby, workday, smartrecruiters, generic.
