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
| Formulaire inconnu (portail maison) | — | non | 0 | mode générique : voir « Suite » |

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

## Suite du chantier 2 (pas fait)

1. **Mode générique** (formulaire inconnu) : relever les libellés, remplir ce qui se reconnaît avec
   certitude (identité, contact, études, CV, liens), laisser le reste « à toi ». Le cerveau sait déjà
   travailler sur un relevé seul (c'est ce que fait Lever). Reste le point de sécurité : sur un site
   inconnu, aucune adresse ne prouve que la page est le formulaire de CETTE candidature. Proposition :
   le clic de la personne sur l'icône, dans l'onglet ouvert par Kairo pour ce remplissage, vaut
   rattachement de CE document — à passer en revue de sécurité avant d'écrire une ligne.
2. **Plusieurs étapes** (Workday, Oracle) : `advance()` existe dans l'interface des adaptateurs et
   répond toujours « final » aujourd'hui. À écrire avec le mode générique : suivre « Next », s'arrêter
   avant le bouton final, un relevé par étape (le serveur le prévoit : `step_index`).
3. **Ashby** dès que la question de l'enregistrement est tranchée, puis **Eightfold** avec le registre
   de « sources », puis le reste par volume.
4. Migration à prévoir quand une plateforme hors de la liste sera remplie : la contrainte
   `copilot_run.provider` (080) n'admet que greenhouse, lever, ashby, workday, smartrecruiters, generic.
