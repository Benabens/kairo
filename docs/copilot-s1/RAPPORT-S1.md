# Copilote — rapport du jalon S1 (07-08/10/2026)

Branche `copilot-s1`. Spec : `docs/COPILOT-SPEC.md` § 15 « Semaine 1 ». Mode d'emploi des
essais : `extension/README.md`. Aucun code de la branche n'est en prod. Migrations 080, 081, 084 :
appliquées en prod par Cowork (constaté le 08/10 : les quatre tables `copilot_*` y existent, vides).

**Ce qui te sépare de tes 3 vraies candidatures** : la connexion de l'extension est codée
(appairage depuis l'app, ta décision du 09/10). Il reste à Cowork deux gestes en prod —
appliquer la migration **087** et déployer la fonction Supabase **`copilot-pair`** — voir
« Connexion de l'extension ». Pour que le copilote coche tes cases de consentement tout seul :
appliquer aussi la **083** (voir « Cases de consentement »).

## Où en sont les critères d'acceptation

| Critère (§ 15) | État |
|---|---|
| 3 vraies candidatures Greenhouse par Ben | **à toi** — le code est prêt, connexion comprise ; prérequis dans `extension/README.md` (dont la 087 et la fonction `copilot-pair`, à Cowork) |
| Banc ≥ 12 témoins dont Pinterest et Jane Street, ≥ 95 %, 0 sûr faux | **14 formulaires, Jane Street compris : 196 / 196 contrôles demandés justes (100 %), 0 sûr faux, 0 écriture ratée** (157 avant les lots du 09/10 : le bloc « Education » et les règles écrites remplissent 39 contrôles de plus) ; niveau 1 : 13 / 13 (les 13 formulaires React) |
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

Le 09/10, au premier lancement sur ta machine, `--check` a refusé ton vrai profil : trois clés
ordinaires (`education.gpa`, `education.coursework`, `availability.max_full_time_months`)
n'étaient pas dans la structure documentée. Elles y sont ; la liste reste fermée (une clé
voisine est toujours refusée). La moyenne n'est pas encore utilisée pour répondre : une
question « GPA » reste « à toi » (voir « Pas fait »).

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
| Attestations cochées seulement par la règle écrite de la personne (083) | sans règle : aucune case cochée (cerveau, agent, 14 témoins) ; avec tes dix règles : les bonnes cases de 3 vrais formulaires, et aucune autre (`witnesses-consent.spec.ts`) |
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

## Connexion de l'extension : appairage depuis l'app (décision du 09/10)

Le modèle d'e-mail de Supabase ne peut pas porter le code à 6 chiffres sur l'offre gratuite ; tu
as choisi la connexion depuis l'app. Dans Kairo, où tu es déjà connecté, **Réglages › Copilote ›
« Connecter l'extension »** (ou « Plus » › « Connecter l'extension » dans la fiche) affiche un
code de 8 caractères ; tu le tapes dans le panneau ; l'extension reçoit SA session.

Ce que garantit le code, test par test (`scraper/tests/test_copilot_pairing_db.py`, 20 tests
sur Postgres ; routes et fonction côté app) :

| Exigence | Comment |
|---|---|
| Usage unique | échangé une fois ; réutilisé → refus |
| Durée courte | 5 minutes ; expiré → refus |
| Stocké haché | la base garde les 3 premiers caractères (qui retrouvent la ligne) et l'empreinte sha256 des 5 autres ; le code n'est écrit nulle part |
| Lié au compte | le code d'un compte ne donne jamais la session d'un autre ; chacun ne voit que ses extensions |
| Limité en essais | 5 essais faux tuent le code, même pour le bon ; la chance de tomber juste est bornée à 5 / 32⁵ ≈ 1,5 × 10⁻⁷ par code, quel que soit le débit ; 10 codes par heure et par compte, un seul vivant |
| Révocable | « Déconnecter » ferme la session Supabase de l'extension (ses jetons de rafraîchissement tombent) et chaque route refuse aussitôt son jeton d'accès ; un nouveau code tue le précédent |
| Pas d'auto-propagation | une extension ne peut pas en appairer une autre : un code ne se demande que depuis le site |

**Le point d'architecture à connaître.** Créer une session pour un compte demande la clé de
service, et elle n'est jamais sur Vercel (`CLAUDE.md`). L'échange est donc fait par une
**fonction Supabase, `copilot-pair`** (nouveau composant, ~150 lignes) : la clé ne quitte pas
Supabase, et la fonction ne s'en sert qu'après que la base a reconnu le code. Vercel ne fait que
relayer. La session rendue est une session Supabase ordinaire : la RLS reste la seule gardienne.
Les autres voies ont été écartées : clé de service ou clé de signature sur Vercel (interdit),
écrire dans les tables internes de l'auth (fragile : elles viennent de changer de format), jeton
maison (il aurait fallu réécrire en SQL tout ce que fait la RLS).

**À faire par Cowork, dans cet ordre** (rien d'autre ne bloque) :
1. appliquer `supabase/migrations/087_copilot_pairing.sql` (additive : une table, six fonctions) ;
2. déployer la fonction `copilot-pair` (`supabase/functions/copilot-pair/index.ts` + `pair.ts`),
   `verify_jwt = false` — elle est publique par nature et ne fait rien sans un code valable ;
3. vérifier : `select has_function_privilege('authenticated', 'public.copilot_pairing_redeem(text,text)', 'execute')`
   doit rendre **false** ; un `POST` sur la fonction avec `{"code":"AAAA-AAAA"}` doit rendre 401.

**Pas éprouvé contre le vrai Supabase** (je n'y ai pas accès en écriture) : l'appel
`admin/generate_link` puis `verify` de la fonction — éprouvés devant une doublure, et la fonction
lancée sous Deno ; la suppression de la ligne `auth.sessions` à la déconnexion (le droit existe
en prod, vérifié en lecture seule). Premier essai réel = ton premier code. Si la fonction
échoue, le panneau dit « La connexion n'a pas abouti. Demande un nouveau code dans Kairo. » et
son journal (Supabase › Edge Functions › Logs) nomme l'étape — jamais un code, une adresse ou
un jeton.

**Revue de sécurité de l'appairage (09/10, relecture indépendante, lecture seule)** : aucune
faille retenue — personne n'obtient la session d'un compte qu'il ne tient pas déjà (fonctions
réservées, colonnes, usage unique sous verrou, essais comptés, session vérifiée contre le compte
du code, relais borné, pas d'appel possible depuis une page). Deux défauts de robustesse
corrigés : une session n'est plus rendue si le code est révoqué pendant qu'elle se crée (elle
est fermée), et une extension n'est dite « connectée » qu'une fois sa session rattachée. Deux
limites à connaître, qui ne viennent pas de l'appairage mais de toute session Supabase :
- **un réglage à activer dans Supabase** (Auth › « Secure password change ») : sans lui, qui
  tient un jeton volé peut poser un mot de passe sur le compte et s'ouvrir une session que
  « Déconnecter » ne ferme pas ;
- un jeton d'accès déjà émis reste valable jusqu'à une heure contre la base elle-même après
  une déconnexion (les routes du copilote, elles, le refusent tout de suite).

La connexion par code reçu par e-mail (spec § 12.1) reste dans le code, éteinte des deux côtés
(`COPILOT_LOGIN.emailCode` côté serveur, `KAIRO_EMAIL_CODE=1` au build de l'extension).

## Cases de consentement : cochées par ta règle, type par type (lot 083, 09/10)

Ta décision (07/10, redite le 09/10) : le copilote coche tout seul. La règle de `CLAUDE.md`
est changée en conséquence : une case n'est cochée **que par la règle que la personne a écrite
pour son type** — sur ton compte, les dix types sont sur « cocher pour moi ».

- **Tes dix règles** sont écrites une fois, sous ton jeton, à ta première ouverture du
  copilote (« Ouvrir dans le copilote » ou Réglages › Copilote), et Kairo te le dit. Tu en
  changes une quand tu veux : Réglages › Copilote › « Cases de consentement » (cocher pour moi ·
  me demander · laisser décochée). Tout autre compte : aucune règle, donc rien n'est coché.
  Repasser tes dix types sur « me demander » ne les fait jamais reposer sur « cocher ».
- **Reconnaître une case** : par des règles écrites (français, anglais, allemand), jamais par
  un modèle. Sur les 242 questions réelles du banc : 6 reconnues, toutes de vraies attestations.
- **L'accord, pas le geste** : une case tournée à l'envers (« cochez pour ne pas recevoir… »)
  reste décochée sur « cocher pour moi ».
- **Toujours posée, même pour toi** : type inconnu, clause étrangère (arbitrage, renonciation,
  cession de droits, conditions générales…), sens incertain. Le panneau dit pourquoi.
- **Ça se voit et ça se défait** : dans le panneau, « cochée · ta règle « traitement de mes
  données » » et un bouton « décocher » ; décochée (panneau ou page), elle n'est plus jamais
  recochée. Le dossier garde le texte de la case, ses types et la règle appliquée.
- **Ce qui compte comme une case** : la case à cocher, et le choix multiple à une seule option
  (« Acknowledge / Confirm » chez Cloudflare, « Je souhaite recevoir… » chez Doctolib).

Éprouvé : base (7 tests), reconnaissance (14, sur les vraies formulations), cerveau et worker
(63), contrat et routes (app), agent de page (4), bout en bout avec la vraie extension, et
**trois vrais formulaires** avec tes dix règles — Doctolib (conservation, données
démographiques, communications), Cloudflare (politique de confidentialité), JetBrains
(conservation) : les bonnes cases cochées, aucune autre, rien sur le bouton final.

À faire par Cowork : appliquer `supabase/migrations/083_attestation.sql` (additive : deux
tables, une fonction). Sans elle, tout marche comme avant : aucune case cochée.

## « Que ça remplisse tout » (premier vrai essai, 09/10)

Ton premier essai (HRT, Data Scientist Intern 2027, `wehrtyou/8257369`) : 36 champs, 12 remplis.
Ta décision : « jveux que ça remplisse tout », puis « faudra que le copilote explique pourquoi
c'est à vérifier et propose des solutions à choisir », pour tous les comptes, pas pour le tien.

**Mesure sur le même formulaire** (vrai relevé de ton run, ton profil local, API publique de
Greenhouse, vrai modèle par `claude-cli`, rien d'écrit en base) : **27 champs sur 36** ont une
réponse (12 avant), dont 16 sûrs et 11 à vérifier ; un seul appel au modèle, ~20 s au premier
relevé, 0 appel aux relevés suivants. Les 9 restants :

| Reste | Combien | Pourquoi |
|---|---|---|
| Facultatifs laissés vides | 6 | prénom d'usage, lettre de motivation, « offer deadlines » (aucune option ne dit « non »), « If yes… », « If other… », second bureau — **plus comptés « à toi »** |
| À toi : nom du lycée, continent du lycée | 2 | absents de ton profil (`education.high_school`, `education.high_school_country`) — remplis dès qu'ils y sont |
| À toi : « Reminder that you can only apply for one role » | 1 | liste à UNE option = accusé de lecture, d'aucun des dix types : posée (règle des cases) — **à trancher** : un onzième type ? |

Avec ton CV choisi dans le panneau et les deux faits du lycée dans le profil : 2 gestes restent
(l'accusé de lecture, et relire les « à vérifier »).

Ce qui a changé (`scraper/apply/fill.py`, `grades.py` ; rien de propre à toi, à HRT ou à l'EPFL) :

- **Bloc « Education » de Greenhouse** (école, diplôme, discipline, dates) : rempli depuis
  `profile.education`, sans modèle. Le worker lit les listes du board par l'API publique
  (`education/degrees`, `disciplines`, `schools`). L'école reçoit le **libellé exact** de la
  liste : la recherche de Greenhouse est une sous-chaîne sensible aux accents — « EPFL » et
  « École Polytechnique… » n'y trouvent rien, « Ecole Polytechnique Fédérale de Lausanne » oui
  (constaté le 09/10). Le diplôme : le niveau du profil dans les mots de la liste, jamais un
  niveau au-dessus, jamais un diplôme que le code ne sait pas situer. Mois de début / fin absents
  du profil : septembre / juin, « à vérifier », avec les mois voisins en alternative.
- **Moyenne** : la tranche ET son échelle ensemble, toujours « à vérifier ». Conversion générale
  (échelle déclarée dans le profil → échelles du formulaire) ; la table de conversion que la
  personne déclare (`education.gpa_tables`) passe devant la proportion, qui reste proposée ; le
  champ libre « sans conversion » reçoit la moyenne telle quelle, avec la note de passage et les
  meilleures notes si le profil les donne (`gpa_pass`, `gpa_best`). Sans moyenne : à la personne,
  en le disant.
- **Droit au travail sur un poste dans plusieurs pays** (Londres ; New York) : répondu quand le
  profil donne la même réponse pour tous, sinon laissé à la personne en disant pourquoi. Jamais
  par un modèle.
- **Lycée** : l'année n'est plus écrite, « sûre », là où le formulaire demande le NOM (constaté
  sur ton essai) ; chaque question reçoit le fait qu'elle demande, ou reste à toi.
- **Choix au jugement** (spec § 7.2, rang 5) : certaines listes restantes vont au modèle, en UN
  appel. Il ne lit que des faits d'études, d'emploi, de disponibilité et l'offre — ni identité,
  ni droit au travail, ni EEO, ni moyenne. Sa réponse n'est gardée que si c'est, mot pour mot,
  une des options qu'on lui a OFFERTES ; elle est toujours « à vérifier ». **La garde est fermée
  par défaut** (revue de sécurité du 09/10, voir plus bas) : une liste ne lui est posée que si
  son libellé dit une intention sans enjeu (provenance, préférence, date, employeur,
  discipline, lieu des études, mobilité) ET que rien, dans le libellé, ne touche à ce qu'il ne
  décide jamais ; jamais un Oui / Non ; et les options qui y touchent (« I agree… », « Women in
  Tech », « Prefer not to say », un niveau de diplôme) ne lui sont pas montrées. Le modèle peut
  ne pas choisir : la question reste à la personne, avec sa raison. Le même code sert le
  worker `sdk` : seul le client du modèle change.
- **Raison et solutions** (`advice` dans le dossier) : chaque champ « à vérifier » dit pourquoi,
  dans le panneau, sans rien déplier ; quand il y a d'autres réponses possibles : « Garder »,
  les alternatives (trois au plus), « Choisir moi-même ». Un clic écrit la réponse dans la page —
  et le champ qui va avec (l'échelle avec la tranche) — et le champ devient le tien. Une solution
  n'est proposée que si elle s'écrit : option de la liste, champ lié ordinaire qui l'accepte.
- **Remplissage interrompu** (onglet fermé) : « Ouvrir dans le copilote » ne refuse plus — il
  REPREND le remplissage vivant (son onglet revient devant ; sinon le formulaire est rouvert et
  rattaché au même remplissage). Rien n'est créé.
- **Pilote des listes à suggestions** : une liste d'écoles s'ouvre sur 100 options avant toute
  saisie ; le pilote n'y cherchait donc jamais l'école. Trouvé par le banc (6 écritures ratées
  sur 6 vrais formulaires), corrigé : ce qui n'est pas affiché se cherche, et l'on attend les
  suggestions de CETTE recherche.

**Revue de sécurité indépendante du lot (09/10)** — un constat de gravité haute, corrigé avant
tout essai : la première garde du choix au jugement ne lisait que le LIBELLÉ, par mots-clés ;
sur les vrais formulaires du banc, « Are you currently eligible to work in the United
States? », « Pronouns », le statut d'immigration (choix multiple), les liens familiaux avec
des employés, « Have you ever worked for… », les prétentions salariales et « Secondary Major »
seraient partis au modèle, et une case de consentement d'un groupe de cases aurait pu être
cochée par lui. Garde refaite, fermée par défaut (ci-dessus). Mesuré sur les 54 listes que le
planificateur laisse vides dans 15 vrais formulaires : **22 posées au modèle** (provenance,
préférences, dates, employeur, mobilité, lieu du lycée), **32 laissées à la personne** — dont
toutes celles-là. Prix : une liste d'intention inconnue reste « à toi » (« most important
factors », langages de programmation…) ; c'est voulu, la liste des intentions s'étend à la
main. La raison écrite par le modèle ne peut plus porter ni lien, ni domaine, ni adresse, ni
numéro (elle s'affiche comme la parole de Kairo). Vérifiés sans constat : `fetch_education`
(hôte fixe, pas de SSRF), la reprise côté serveur (RLS), `kairo:run` (origine, compte, adresse),
les solutions d'un clic (jamais un sensible, une case, un document, une valeur hors liste),
aucune réponse dans les journaux. Résiduel dit : la garde reste un lexique + une structure ;
une question sensible au libellé inattendu ET d'intention reconnue passerait — d'où le second
barrage (consigne de refus au modèle) et l'état « à vérifier ».

Preuves : cerveau 66 tests sur les relevés réels de HRT et les questions réelles du banc
(`test_copilot_fill_all.py`, `test_grades.py`, `test_greenhouse_education.py`) + 5 du worker ;
37 règles contre-éprouvées par mutation (22 côté cerveau, 15 côté app : retirée, chacune fait
rougir un test) ; contrat
et routes de l'app ; panneau de bout en bout avec la vraie extension (raison, solutions d'un
clic au clavier, « Garder », reprise d'un remplissage) ; banc des 14 vrais formulaires :
181 / 181. **Aucune migration** : `advice` vit dans le dossier.

Limites dites : le premier relevé d'un formulaire attend le modèle (~20 s ici) avant d'écrire
quoi que ce soit — deux passes (faits d'abord, jugement ensuite) seraient mieux, pas fait ; le
worker ne prend ce code qu'une fois relancé ; les raisons du modèle sont en français mais de sa
plume (une faute d'accord vue sur l'essai) ; la conversion par table attend que tu déclares la
tienne.

## Lot 2 (09/10, après-midi) : « tu peux tout donner à l'IA », valeurs fausses, onzième type, règles écrites

Brief de Cowork `kcop-lot2`, d'après le banc des 30 formulaires de kbench (PR #19,
`docs/COPILOT-BENCH.md`). Chiffres mesurés avec SON banc, lancé sur ce code : voir la fin.

**La garde est rouverte (ta décision, après la revue de sécurité)** — « tu peux tout donner à
l'IA parce que dans tous les cas c'est toi qui cliques sur submit, donc c'est libre à l'humain
de vérifier avant ». Le modèle propose sur TOUTES les listes restantes (déclarations — salaire,
agent public, aptitudes, passé avec l'entreprise —, Oui / Non, préférences, compétences,
intentions inconnues), toujours « à vérifier », avec sa raison et ses alternatives. Une
estimation sans fait à l'appui le dit en tête : « Ton profil ne le dit pas : … ». Ce qui reste
hors de sa portée, et pourquoi :

| Classe | Qui répond | Pourquoi pas le modèle |
|---|---|---|
| Droit au travail, immigration | le profil, par pays (règles écrites) | il ne lit ni nationalité ni réponse sensible : il ne pourrait que parier, au risque de contredire le profil — la règle « jamais contre un fait du profil » ne tiendrait pas |
| Identité, démographie (EEO, pronoms) | tes réponses fermées | jamais dans un prompt (ta consigne) |
| Notes, scores de tests | le profil + la conversion | une note ne s'estime pas ; sans elle, à toi |
| Consentements, attestations, accusés de lecture | ta règle écrite par type (onze types) | règle non négociable du § 1 |
| Diplôme et école du bloc Education | le profil | jamais un diplôme que le code ne sait pas situer |

Deux points où je n'ai PAS suivi le brief à la lettre, à trancher par toi :
1. « si le profil ne dit rien d'un fait, le modèle peut proposer » : fait pour tout (diplôme
   compris, avec le garde « jamais au-dessus de celui du profil »), **sauf le droit au travail**.
   Le modèle n'y aurait aucun fait (ta nationalité n'est pas dans le prompt, par règle) : sa
   proposition serait un pari sur une déclaration légale. À la place, les règles écrites
   couvrent maintenant bien plus de formulations (voir C) ; ce qui reste est à toi, avec la
   raison. Dis « oui » et je l'ouvre : une ligne à changer (`_RX_NEVER`).
2. Gardé de la revue de sécurité, comme demandé : options « gardées » jamais montrées au
   modèle, réponse acceptée seulement parmi les options offertes, raison sans lien ni adresse,
   ni identité ni sensible dans le prompt.

**Envoi automatique** : `autoSubmitBlocker` (contrat) — un formulaire qui porte un choix du
modèle pas encore relu ne part jamais tout seul. L'envoi auto n'existe pas en S1 ; la règle
l'attend, testée.

**A. Valeurs fausses dans un champ « sûr » : les trois sont corrigées**, plus les précisions
remplies d'office. « postgraduate discipline(s) » (diplôme que le profil ne prépare pas) reste
vide et le dit ; un champ de FICHIER ne reçoit jamais un texte ; « If … not listed, please
specify » n'est plus rempli sans que la question d'avant l'appelle.

**B. Onzième type de case : l'accusé de lecture** (migration **088**, écrite et éprouvée sur
Postgres local, **à appliquer par Cowork**). Coché par la règle de la personne pour ce type,
posé sinon ; une liste à UNE option sans type reconnu est un accusé de lecture par sa forme ;
une case qui a déjà un type ne dépend pas de lui (tes cases déjà cochées le restent avant
comme après la 088). Sur ton compte : la ligne est posée une fois à ta prochaine ouverture du
copilote, et l'app te le dit.

**C. Règles écrites pour ce que le profil sait déjà** (aucun appel de modèle) : droit au
travail (options en phrases, « eligible / permission to work in… », pays nommé, question lue
dans l'ordre du libellé, lieu « City, ST ») ; fin d'études dans les listes maison (années,
mois, saisons, périodes — `apply/dates.py`) ; diplôme préparé ; pays de résidence, « located in
the EU / the US / <ville> » ; prénom d'usage requis ; langues parlées ; « Are you
Hispanic/Latino? » que seule la page pose. **Un défaut latent corrigé en passant** : « San
Francisco, CA » en fin de lieu était lu comme le Canada.

**E. Stabilité** : même question → même réponse pour un compte. Le worker lit ce que le compte
a déjà répondu aux mêmes questions sur ses autres candidatures (sa propre réponse d'abord) —
sans table nouvelle, sans migration ; source « mémoire », « à vérifier ».

**Mesure avec le banc de kbench** (`copilot_forms_bench.py`, pris tel quel sur sa branche
`copilot-bench` et lancé sur ce code ; 30 formulaires, 815 champs, profil fictif complet) :

| Mesure | Champs remplis | dont sûrs | dont à vérifier | Requis remplis (sur 622) | Formulaires prêts |
|---|---|---|---|---|---|
| Premier essai (`bf90bd2`), sans modèle — mesure de kbench | 328 (40,2 %) | 310 | 18 | 254 (40,8 %) | 1 |
| Après « tout remplir » (`f6e135f`), modèle + dix règles — mesure de kbench | 572 (70,2 %) | 427 | 145 | 480 (77,2 %) | 2 |
| Lot 2, sans modèle | 479 (58,8 %) | 439 | 40 | 391 (62,9 %) | 1 |
| Lot 2, sans modèle, onze règles | 503 (61,7 %) | 463 | 40 | 414 (66,6 %) | 1 |
| **Lot 2, modèle + onze règles** (`run --llm --rules all`) | **638 (78,3 %)** | 463 | 175 | **542 (87,1 %)** | **6** |

**HRT (wehrtyou/8257369) : 30 / 36, requis 27 / 27 — formulaire prêt** (12 / 36 à ton premier
essai ; 29 / 36 et 26 / 27 après « tout remplir »). Les 6 vides sont tous facultatifs. Avec TON
profil (mesure à blanc, vrai relevé, vrai modèle) : 30 / 36 aussi, un seul requis encore à toi —
le nom de ton lycée, absent du profil.

Prêts : HRT 8257369, Jane Street, Jump Crypto, Pinterest Dublin, Figma ×2. À UN requis près : six
autres (HRT 8052083, Cloudflare, Scale AI ×2, Robinhood, Affirm). 36 appels au modèle, 0 erreur ;
la même question reçoit la même réponse d'un formulaire à l'autre (les deux Optiver : « Search
Engine » deux fois).

Les 80 requis encore vides, par motif : droit au travail 13 (lieu du poste réduit à une ville —
« London », « Chicago; New York », « In-Office » — ou trois options dont deux « Yes », ou statut
de citoyenneté : à la personne), bloc Expérience 12 et employeur 4 (→ rubrique D), notes 11
(barèmes « academic performance rating », SAT / ACT, GPA de SpaceX : pas encore convertis),
consentements 10 (posés en Oui / Non, ou clause étrangère : hors des règles par conception),
déclarations 6, identité 4 (pronoms, nom d'usage), textes 3, documents 3, disponibilité 3,
divers 11.

Ce que la relecture demande encore : 135 champs sont des choix du modèle (« à vérifier »). Je
n'ai pas relu ces 135 valeurs une à une sur ce passage ; kbench l'avait fait sur 118 au passage
précédent (justes sur les faits du profil, plausibles mais inventées ailleurs). Les 35 valeurs
des règles écrites, elles, sont relues et justes.

**D. Rubriques de profil manquantes — proposition (rien n'est codé : dis lesquelles tu veux).**
Chaque rubrique est générique, facultative, et ferme un motif du banc :

```yaml
identity:
  preferred_name: ""      # prénom d'usage (sinon : le prénom, « à vérifier ») — 6 champs requis
  pronouns: ""            # servis tels quels, jamais déduits ; vide : à toi — 9 champs
  postal_code: ""
employment:               # → bloc « Experience » de Greenhouse (12) et « employer / job title » (8)
  positions:
    - { employer: "", title: "", start: "AAAA-MM", end: "AAAA-MM | present", location: "", kind: "internship | job | teaching | research" }
skills:                   # « months of experience in C++ », « preferred language » (13)
  programming:
    - { name: "Python", since: "AAAA-MM" }   # la durée se CALCULE, elle ne s'estime plus
  preferred_language: ""
application:
  source_default: ""      # « How did you hear about us? » (20) : l'option la plus proche, « à vérifier »
  interests: []           # équipes / domaines, par ordre de préférence (18)
  locations: []           # villes préférées, par ordre (6)
tests: { sat: null, act: null, gre: null }   # absents : la question reste à toi (5)
declarations:             # ce que les formulaires font déclarer (18) ; absent : le modèle propose, « ton profil ne le dit pas »
  adult: ""               # yes | no
  government_official: "" # yes | no
  relatives_at_company: ""
  salary_expectation: ""
```

## Écarts avec la spec

- `dependsOn` d'un relevé ne porte que la clé de la question déclencheuse, pas sa réponse.
- Une saisie de toi dans la page n'est jamais écrasée (elle rejoint le dossier).
- CV choisi une fois dans le panneau et gardé sur l'appareil (le compartiment `apply-documents`
  n'était pas en prod au démarrage) ; route `/documents` non écrite.
- La 080 élargit elle-même `application_event_source_check` (l'annexe le faisait en 085).
- L'agent de page orchestre son remplissage ; le panneau est une vue (il interroge quand même
  toutes les 2 s tant qu'il est ouvert).
- Connexion : appairage depuis l'app au lieu du code par e-mail de la spec § 12.1 (décision du
  09/10), et une fonction Supabase pour créer la session.
- 083 : le choix « me demander » s'écrit en base (l'annexe le disait par l'absence de ligne),
  pour que tes règles ne soient posées qu'une fois ; pas de ligne vaut toujours « demander ».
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
- **Cases de consentement, ce que les règles ne couvrent pas** (voir la section dédiée) :
  la question Oui / Non (« I certify… », Datadog, Monzo) et la déclaration à plusieurs options
  (sanctions chez Databricks) restent à toi — la spec les confie à la mémoire des réponses (S2) ;
  « la ranger dans un type » pour une case inconnue n'a pas encore d'écran (la base et le
  cerveau savent déjà lire une formulation rangée) ; une case que le site coche d'office et que
  ta règle « laisse » n'est pas décochée par le copilote.
- **Moyenne (GPA)** : admise dans le profil, pas encore écrite par le copilote. La brancher
  demande de décider quoi faire de l'échelle (ta moyenne sur 6 face à un champ « out of 4.0 ») :
  proposée « à vérifier », jamais « sûre ».
- Relevés de niveau 1 : faits autrement que prévu — pas un `survey.json` relu à la main, mais le
  relevé du DOM figé de chaque témoin comparé à l'API publique du formulaire
  (`bench/level1.spec.ts`, 13 / 13). Il a fait trouver les choix multiples rendus en cases
  (6 formulaires sur 13), gérés depuis par le pilote `checkbox_group`.
- Coffre local des sensibles ouverts, quota du plan sur `POST /batches`, anti-force brute sur la
  connexion par code, connexion réelle à Supabase Auth (éprouvée par doublure seulement).
- Vraie page de confirmation du gabarit React : non relevée (il faudrait envoyer). Détection par
  adresse, bloc connu, ou « formulaire disparu + page qui remercie » ; secours dans le panneau.
