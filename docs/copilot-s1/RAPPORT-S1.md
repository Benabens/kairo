# Copilote — rapport du jalon S1 (07-08/10/2026)

Branche `copilot-s1`. Spec : `docs/COPILOT-SPEC.md` § 15 « Semaine 1 ». Mode d'emploi des
essais : `extension/README.md`. Aucun code de la branche n'est en prod. Migrations 080, 081, 084 :
appliquées en prod par Cowork (constaté le 08/10 : les quatre tables `copilot_*` y existent, vides).

**Ce qui te sépare de tes 3 vraies candidatures : une seule chose, la connexion de l'extension**
(l'e-mail de Supabase ne porte pas le code — trois voies plus bas, à toi de trancher).

## Où en sont les critères d'acceptation

| Critère (§ 15) | État |
|---|---|
| 3 vraies candidatures Greenhouse par Ben | **à toi** — le code est prêt, **mais la connexion de l'extension est bloquée** (voir plus bas) ; prérequis dans `extension/README.md` |
| Banc ≥ 12 témoins dont Pinterest et Jane Street, ≥ 95 %, 0 sûr faux | **14 formulaires, Jane Street compris : 157 / 157 contrôles demandés justes (100 %), 0 sûr faux** ; niveau 1 : 13 / 13 (les 13 formulaires React) |
| Les 8 tests de règles non négociables | passent (tableau plus bas) |
| Marques à leur place, jamais sur invisible / bouton final / captcha, rien d'ajouté au formulaire | 27 tests du calque + les 13 témoins |
| Invariant du choix 3 (jamais d'incertain sans marque) | tenu : agent (test dédié) et banc (0 sur 13 témoins) |
| Garde-fou (compteur, « ok », bouton final intact) | tests du panneau et de l'agent ; le bouton final ne reçoit que tes gestes |
| `sent_unreviewed`, captcha, accusé de réception sur les 3 vraies | **à mesurer sur tes essais** (la mesure est écrite, vue `copilot_first_try`) |
| Rapport synthétique vs `chrome.debugger`, `isTrusted`, Simplify → Q2 | ci-dessous : **Q2 reste « non »** |
| Domaine d'arrivée des 200 meilleures offres LinkedIn / Indeed | **partiel** : 19 offres Indeed mesurées, LinkedIn à ta main (`mesure-linkedin.html`) |
| Coût réel du calque | ci-dessous |
| Migrations 080, 081, 084 éprouvées et envoyées | éprouvées (14 tests SQL) ; **appliquées en prod par Cowork** |

## Le banc (vrais formulaires, vraie extension, vrai cerveau)

14 formulaires publics de 12 entreprises, enregistrés vides le 07/10 avec leurs scripts, rejoués
hors ligne à leur vraie adresse (`extension/bench`, 21 Mo). `tests/e2e/witnesses.spec.ts` charge
la vraie extension, fait tourner le planificateur réel sur un profil fictif (« Ada Martin ») et
relit la page par un lecteur indépendant des pilotes.

- Les 14 formulaires : **157 contrôles demandés, 157 justes du premier coup**, 0 écriture ratée
  (Jane Street : 15 / 15, sur son gabarit à lui — listes « chosen », listes maison, e-mail à
  confirmer, bloc étudiant replié).
- **297 questions** sur les 13 formulaires React ; le cerveau en a demandé **142** ; **142 justes
  du premier coup**. 155 restent « à toi » : c'est la couverture du cerveau (pas de mémoire ni de
  banque de réponses pour le profil fictif) — l'objet de S2, pas un défaut d'écriture.
- 0 valeur fausse dans un champ sûr · 0 incertain écrit sans marque · 0 case cochée · 0 événement
  sur le bouton final · 0 requête sortie · aucune valeur dans le relevé envoyé à Kairo.
- Gabarit « classique » (non React) : introuvable, les 9 boards essayés redirigent vers React.

Le banc a fait trouver cinq défauts que les fixtures ne montraient pas (corrigés, chacun gardé
par un test) : la liste de Greenhouse ne s'ouvre que sur un `click` ; relevé et écritures
partaient pendant la sonde d'hydratation ; la sonde gardait un champ que la page avait remplacé
en s'hydratant (Doctolib) ; une page qui remonte son formulaire efface ce qui y était écrit ; et,
sur Jane Street, **un champ « sûr » qui répondait à une autre question que celle de la page** :
l'API demande l'année de fin du lycée, la page pose sur le même contrôle « What year did you
begin your undergraduate degree? ». Règle ajoutée : quand la page et l'API nomment deux faits
différents du profil, c'est la question LUE qui reçoit sa réponse, sous son libellé, et elle
n'est jamais « sûre » (mesuré sur ce formulaire : un seul champ concerné).

## Les commandes du mode d'emploi, exécutées pour de bon

En fusionnant main le 08/10, la commande du worker a été lancée telle que tu la lanceras :
**elle plantait avant de lire ses options** (constante de routage mal nommée — tous les tests
passaient, aucun n'entrait dans `main()`). Corrigé, et chaque point d'entrée du mode d'emploi
est maintenant exécuté par un test : `--check`, une passe sur la file (tâche prise pour ce
backend, servie pour son compte, close ; une erreur imprévue ne porte jamais son message),
et « Ouvrir dans le copilote » de bout en bout (la fiche dit qu'un lot existe → l'extension
ouvre l'onglet, le rattache à l'annonce, le formulaire se remplit).

Reste non exécuté contre du réel, faute de pouvoir le faire sans toi : la connexion (Supabase
Auth), l'app locale branchée sur ta base, et la page de confirmation d'un vrai envoi.

## Synthétique ou `chrome.debugger` — décision Q2

`bench/input-modes.spec.ts`, sur les 13 formulaires React, les trois familles difficiles :

| | Listes react-select | Ville (suggestions du réseau) | Téléphone à indicatif | Total |
|---|---|---|---|---|
| Événements synthétiques (pilotes) | 85 / 85 | 10 / 10 | 13 / 13 | **108 / 108** |
| Entrée CDP (`Input.*`, ce que ferait `chrome.debugger`) | 85 / 85 | 10 / 10 | 13 / 13 | 108 / 108 |

Critère de la spec : synthétique ≥ 98 % → `chrome.debugger` n'est pas construit. **Q2 reste
« non »** ; la couture « mode d'entrée » n'existe pas dans le code.

- **`isTrusted` constaté** : en CDP, tous les événements reçus par la page sont `isTrusted = true`
  (209 clics, 169 touches, 117 saisies) ; en synthétique, tous `false`.
- **Mais la spec se trompait sur un point** (§ 5.1-6, § 9.4) : les `input` / `change` NÉS d'un clic
  synthétique sur une case ou un bouton radio sont `isTrusted = true`. Tes corrections se
  reconnaissent donc autrement : un vrai geste (touche, pointeur, collage, saisie de texte de
  confiance), puis comparaison de ce que la page montre à ce que le copilote y a laissé.
- **Simplify** (v3.1.8, manifeste lu) : pas de permission `debugger`, 0 appel `chrome.debugger`
  dans son code (`simplify-manifest.md`). Le leader du secteur remplit en synthétique.
- **Onglet caché** (`bench/hidden-tab.mjs`, CDP brut — Playwright émule le focus) : les cinq
  familles de contrôles s'écrivent dans un onglet caché, même jamais affiché, alors que
  `requestAnimationFrame` n'y tourne pas. Limite : fixture React, pas un vrai formulaire rendu
  par le serveur — à revoir avec le mode lot (S2).

## Les règles non négociables, test par test

| Règle (§ 14.4) | Test |
|---|---|
| Jamais de Submit automatique | 13 témoins + fixtures : 0 événement sur le bouton final et le formulaire ; `advance()` rend `final` ; `send()` n'existe pas |
| Jamais de captcha | `isForbidden` (pilotes) : aucun champ ni cadre de captcha écrit ; domaines de captcha coupés au banc |
| Jamais de compte ni de mot de passe | `type=password` et champs de paiement jamais écrits, jamais relevés |
| Jamais de diplôme inventé | `test_a_degree_above_the_profile_is_never_claimed` (modèle factice qui dit « Yes ») |
| Jamais de droit au travail que tu n'as pas | table du profil seule ; pays absent → vide ; aucun prompt ne porte la question |
| Attestations jamais cochées d'office | cerveau, agent, banc : aucune case cochée (voir « Pas fait ») |
| « Infos candidatures » hors du profil | `prof.closed_profile` refuse toute clé hors `profile.example.yaml` ; religion, famille jamais pré-remplies |
| Jamais de sensible dans un journal, un prompt, un relevé, une mesure | marque espionne côté cerveau ; relevé et mesure sans valeur côté extension |

## Où mènent LinkedIn et Indeed (mesure partielle)

Top 200 : 137 LinkedIn, 63 Indeed. Indeed, 19 offres appariées : 13 sites maison (Amazon, Apple,
Google, Meta…), 3 Workday, 1 Lever, 1 Oracle Cloud, 1 candidature sur Indeed même
(`mesure-linkedin-indeed.md`). LinkedIn : rien d'automatique (Q3) — page de saisie prête, à toi
de cliquer. **L'ordre des semaines 3-4 n'est pas confirmé** : l'échantillon est trop petit ; il
confirme seulement que Workday est bien derrière ces liens et que le générique sera très sollicité.

## Coût réel du calque

Spec : 3,75 jours en S1 (calque commun 2,5 · ancres 0,75 · vérification 0,5). Réel : le calque
commun et ses 27 tests ont pris une passe d'agent d'environ 45 minutes ; l'ancre de chaque pilote
tient en une ligne ; la vérification est tombée avec le banc. **S2 et S3 peuvent retirer presque
tout leur poste « marques »** (1 et 1,25 jours) — à confirmer sur Lever / Ashby, dont les
contrôles sont natifs.

## Revue de sécurité (08/10)

Revue de la branche, en lecture seule, périmètre : routes, extension, worker, migrations. Un
constat retenu (gravité moyenne), exact à la relecture :

- **Une page se rattachait à un remplissage par un numéro d'annonce que l'auteur de l'adresse
  choisit** : l'identité de l'annonce était lue dans toute l'adresse (fragment compris, `gh_jid`
  avant `token`), le board n'était comparé nulle part, et tout cadre `greenhouse.io` d'un onglet
  rattaché héritait du remplissage — CV compris. Un formulaire Greenhouse d'un tiers, embarqué
  dans une page hostile, pouvait ainsi recevoir le dossier. Et une adresse contenant
  `/confirmation` marquait la candidature « envoyée » sans aucun clic observé.
- **Corrigé** (commits `0a0c02e` worker, `a6a94d4` lecture de l'adresse, `8ca6936` extension
  et API) :
  - le serveur tient l'identité de l'annonce de chaque remplissage (`jobRef`, board + numéro) ;
  - le service worker lit l'identité d'un document dans l'adresse que Chrome rapporte, jamais
    dans ce que la page déclare, et seulement dans ce qui choisit le formulaire servi (jamais le
    fragment, jamais `gh_jid` sur un hôte Greenhouse) ; board ET numéro doivent être ceux du
    remplissage — côté worker aussi ;
  - seul le **document principal** d'un onglet sert un remplissage : le script n'est plus posé
    dans les cadres, un cadre n'est jamais admis, et API, CV et commandes du panneau ne vont
    qu'au document admis (`documentId`) ;
  - une confirmation ne vaut qu'**après un clic observé** : le clic laisse sa marque avant
    toute attente ; une adresse « …/confirmation » ouverte par un lien ne marque rien ; une
    confirmation vue sans clic observé passe par « As-tu bien envoyé ? ».
- Éprouvé avec la vraie extension (`extension/tests/e2e/security.spec.ts`) : même numéro chez
  une autre entreprise, adresse de la revue (fragment, `gh_jid`), formulaire embarqué chez un
  tiers, cadre parasite dans l'onglet du remplissage, lien direct vers une confirmation. Chaque
  règle a été retirée une fois : son essai rougit, et lui seul.
- Conséquence assumée : un formulaire Greenhouse **embarqué dans la page carrière d'un
  employeur** n'est pas rempli en S1 (le copilote ouvre l'adresse du formulaire lui-même).

Examiné et écarté : exemption du middleware (chaque route vérifie le jeton), accès croisé entre
comptes (identifiants vérifiés, RLS, file routée par la base), message externe (origine
vérifiée), worker (ni shell, ni chemin, ni YAML bâtis sur un contenu de base ou de relevé ;
journaux et résultats sans valeur). Durci au passage, sans chemin d'attaque connu depuis une
page : les cinq appels du script de page en liste blanche (méthode + chemin ; ni « \ » ni « .. »,
même encodés), stockage local de l'extension fermé aux scripts de page.

## Connexion de l'extension : bloquée tant que l'e-mail ne porte pas le code

La connexion par code est codée et testée par doublure, mais le modèle d'e-mail « Magic Link »
ne peut pas recevoir `{{ .Token }}` sur l'offre gratuite de Supabase avec le fournisseur d'e-mail
par défaut (constat de Cowork, 08/10). **Sans connexion, pas de vraie candidature.** Changer le
mécanisme d'authentification est une décision de sécurité : elle est à Ben. Trois voies :

| Voie | Ce que c'est | Coût | Ce que ça change pour la sécurité |
|---|---|---|---|
| A. E-mail par un SMTP à soi (Resend, prévu par le chantier 5) | le modèle devient modifiable, le code arrive | réglage, aucun code | rien : c'est le mécanisme de la spec § 12.1 |
| B. Coller dans le panneau le lien reçu par e-mail | le panneau en tire le jeton du lien et le fait vérifier par la route existante | petit (panneau + une route) | rien d'essentiel : même preuve (l'e-mail), autre support ; non éprouvé contre le vrai Supabase |
| C. Session du site | l'extension appelle `/api/copilot/*` avec les cookies de Kairo, sous un en-tête qu'elle seule pose | petit | **change le modèle** : plus de session propre à l'extension ; la spec § 12.1 l'envisage « à éprouver », « non retenue par défaut : rien ne la documente » |

Un jeton d'appairage maison (émis par l'app, récupéré par l'extension) n'est pas dans le
tableau : ce ne serait pas un jeton Supabase, donc il faudrait la clé de service sur Vercel
(interdit par `CLAUDE.md`) ou réécrire en SQL tout ce que la RLS fait aujourd'hui.

## Écarts avec la spec

- `dependsOn` d'un relevé ne porte que la clé de la question déclencheuse, pas sa réponse.
- Une saisie de toi dans la page n'est jamais écrasée (elle rejoint le dossier).
- CV choisi une fois dans le panneau et gardé sur l'appareil (le compartiment `apply-documents`
  n'était pas en prod au démarrage) ; route `/documents` non écrite.
- La 080 élargit elle-même `application_event_source_check` (l'annexe le faisait en 085).
- L'agent de page orchestre son remplissage ; le panneau est une vue (il interroge quand même
  toutes les 2 s tant qu'il est ouvert).
- Permissions réellement demandées : `sidePanel`, `storage`, `*.greenhouse.io`, l'hôte de Kairo,
  et — pour Jane Street — `activeTab` + `scripting` (aucun avertissement à l'installation, aucun
  droit permanent sur un site d'employeur : c'est ton clic sur l'icône qui ouvre CET onglet).
- Le build en ligne vise `https://kairo-career.vercel.app` : `kairocareer.app` sert la landing
  (`/login` → 404, constaté le 08/10). Réglage du build (`KAIRO_API_BASE`), à changer à la bascule.
- Quand la page pose un autre fait du profil que l'API sur le même contrôle, la page l'emporte
  et le champ est « à vérifier » (la spec ne prévoyait pas le cas).

## Pas fait

- **Jane Street, ce qui reste à voir sur ton essai** : l'arrivée par le clic sur l'icône
  (`activeTab`) n'est pas rejouée par le banc, qui déclare le site d'office — premier point à
  me confirmer ; sa confirmation (« Thank you for your application ») n'a jamais été vue ; les
  pronoms (fausses cases) restent à toi. Le relevé attribue le bloc étudiant à la dernière
  question écrite (`visitor_visa`) et non à celle qui l'a révélé (`student`) : sans effet en S1
  (`dependsOn` est gardé, rien ne le lit encore), à corriger avant que S2 s'en serve.
- **Autres employeurs qui hébergent leur formulaire** : une entrée de recette par employeur.
- **Cases de consentement cochées par règle** (ta décision du 07/10 au soir, spec § 7.5) :
  migration 083, règles écrites par type, « accord, pas le geste ». `CLAUDE.md` dit encore
  « jamais cochées automatiquement ». Ce que les 14 témoins montrent, à prendre en compte dans
  ce lot — un engagement prend QUATRE formes sur de vrais formulaires, pas une :
  1. la case isolée (consentement RGPD, conservation du dossier N jours, consentement
     démographique — annoncés par `data_compliance` de l'API : Doctolib, JetBrains, GetYourGuide) ;
  2. le choix multiple à UNE option (« Acknowledge/Confirm » chez Cloudflare, « Je souhaite
     recevoir… » chez Doctolib) — une case qui a l'air d'une question ;
  3. la liste Oui / Non (« I certify that the information… is true », « I understand my
     application will be processed in accordance with… » chez Datadog, Monzo) — la spec § 7.5 la
     range dans la mémoire des réponses, pas dans les règles de case ;
  4. le choix multiple qui déclare (sanctions chez Databricks : « None of the above »).
  Les règles par type ne couvrent que 1 et 2 ; 3 et 4 demandent la mémoire (S2).
- Relevés de niveau 1 : faits autrement que prévu — pas un `survey.json` relu à la main, mais le
  relevé du DOM figé de chaque témoin comparé à l'API publique du formulaire
  (`bench/level1.spec.ts`, 13 / 13). Il a fait trouver les choix multiples rendus en cases
  (6 formulaires sur 13), gérés depuis par le pilote `checkbox_group`.
- Coffre local des sensibles ouverts, quota du plan sur `POST /batches`, anti-force brute sur la
  connexion par code, connexion réelle à Supabase Auth (éprouvée par doublure seulement).
- Vraie page de confirmation du gabarit React : non relevée (il faudrait envoyer). Détection par
  adresse, bloc connu, ou « formulaire disparu + page qui remercie » ; secours dans le panneau.
