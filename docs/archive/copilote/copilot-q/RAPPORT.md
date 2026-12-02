# Copilote — il ne devine plus : il demande, il retient (13/10/2026)

Branche `copilot-q`, PR #37. Source : le brief de Cowork du 13/10 après le premier vrai envoi de bout en
bout (HRT Data Scientist Intern, Greenhouse : 20 champs justes sur 36, 8 réponses corrigées à
la main). Rien n'est appliqué ni déployé par cette session. Valable pour tous les comptes : rien
n'est écrit pour une personne, une école ou un employeur.

## 1. Ce qui change, point par point du brief

| # | Demande | Cause (prouvée comment) | Ce qui change |
|---|---|---|---|
| 1a | Il devine au lieu de demander | Deux mécanismes : des règles qui supposaient (« le plus courant » : septembre / juin ; « j'ai supposé juin » pour la date à plein temps) et un modèle à qui l'on disait « réponds à TOUT, même quand les faits ne disent rien ». Tests rouges sur le VRAI formulaire de l'envoi, un par devinette (`scraper/tests/test_copilot_asks.py`) | Un fait sur la personne n'est jamais deviné. Mois et dates : la question est « à toi », avec sa raison et les options de la page. Le modèle ne fait plus que DIRE, dans les mots d'une liste, un fait du profil que le code a rattaché à la question (« France » → « Europe ») ; il ne reçoit que ce fait, et sa réponse reste « à vérifier », le fait brut à côté. Sans fait à lire : aucun appel. Voir § 2 |
| 1b | Ce qu'elle répond est retenu | Rien ne retenait une réponse en dehors du dossier de la candidature | « Retenir pour mes prochaines candidatures » sous chaque réponse qu'elle donne dans le panneau ; table `copilot_answer` (migration 116) ; la fois suivante la même question a sa réponse, « sûre », sans être reposée. Voir § 3 |
| 2 | Questions de diversité | Réglages écrivait « ne pas répondre » d'office (`emptySensitive`) et le modèle de profil aussi | Rubrique « Questions de diversité » : chaque réponse se choisit, « Ne pas répondre » compris ; « Non renseigné » = la question est posée dans le formulaire. Chiffré comme avant. Voir § 4 |
| 3 | Champs de profil manquants | — | Mois de début, mois prévu du diplôme, lycée (nom, pays ; l'année existait), fin du semestre, reprise des cours, source habituelle des offres, proche chez l'employeur : dans le profil, dans Réglages, et lus par le planificateur. Voir § 5 |
| 4 | Multi-sélection : écrire ajoute | **Pas le pilote** (il remplace : 5 tests verts sur un vrai formulaire du banc). Voir § 6 | La réponse d'une question sensible à choix multiple est gardée dans le dossier ; « ne pas répondre » ne va avec aucune autre réponse, dans le panneau comme dans la page |

## 2. « Il ne devine plus » : la règle, et ce qu'elle remplace

**Conflit avec une décision antérieure, tranché par la plus récente.** Le 09/10 : « tu peux
tout donner à l'IA, c'est toi qui cliques sur submit » — le modèle proposait sur toutes les
listes. Le 13/10 : un fait sur la personne n'est jamais deviné. La seconde remplace la première
(`CLAUDE.md`, règle « Copilote : il ne devine pas, il demande »). Ce qui reste de la première :
tout ce qui n'est pas un fait en correspondance exacte est « à vérifier », avec sa raison.

Comment le code décide (`scraper/apply/fill.py`) :

1. le planificateur rattache la question à un fait du profil (`source = profile:<chemin>`) ;
2. le fait manque → `_ask` : champ vide, « à toi », raison (`MISSING`) ;
3. le fait est là et une option le dit mot pour mot → « sûr » ;
4. le fait est là mais aucune option ne le dit tel quel (`wanted`) → le modèle le lit dans la
   liste (`fact_of`, `judge`) : « à vérifier », raison = « Ton profil dit « France ». … »,
   `advice.basis` = le fait lu. Sans modèle, ou s'il décline : « à toi » ;
5. aucun fait ne répond à la question (« When did you first hear about us? », un bureau
   préféré) → `_leave` : « à toi », jamais posée à un modèle.

Ce que le modèle reçoit a changé : plus l'offre, plus la liste des faits du profil — seulement,
par question, le fait à lire. Le prompt ne contient donc ni la ville, ni les années, ni le
reste des études (test : `test_what_the_model_never_reads_and_never_answers`).

Les dossiers d'avant : une proposition faite sans fait à l'appui (`llm:choice` sans
`advice.basis`) n'est jamais rejouée au relevé suivant — sauf si la personne l'avait validée
(« ok »), auquel cas c'est sa réponse. La mémoire entre candidatures ne reprend que ses
réponses, ou une lecture qu'elle a validée.

Les quatre devinettes du 13/10, sur le formulaire de l'envoi :

| Question | Avant | Maintenant, profil muet | Maintenant, profil renseigné |
|---|---|---|---|
| « When did you first hear about HRT? » | « I have not heard… » | à toi (6 options) ; se retient pour HRT | sa réponse retenue, « sûre » |
| « Where did you attend high school? » | « Europe » | à toi : « Le pays de ton lycée n'est pas dans ton profil. » | « France » lu comme « Europe », à vérifier |
| Mois de début / fin d'études | « September » / « June » | à toi, 12 mois | le mois du profil, « sûr » |
| « earliest full-time » | « August 2028 » (juin supposé) | à toi : « Cette date dépend du mois de fin de tes études… » | première date après le mois du diplôme, à vérifier |

Une liste d'ANNÉES, elle, ne dépend pas du mois : elle reste répondue depuis l'année du profil
(`dates.from_`).

Une règle d'avant qui devinait aussi, trouvée à la relecture et corrigée : « Are you currently
a student? » recevait « No » quand le profil n'avait pas d'école. L'absence d'un fait n'est pas
un « non » : la question est posée.

Effet mesuré sur ce formulaire (profil fictif des tests, 36 champs, avec modèle) : à profil
égal, **25 → 17** champs remplis au premier passage. Les 8 de moins sont exactement ce qui était
deviné : les 2 mois, la date à plein temps, quand et comment elle a connu l'entreprise, la
région du lycée, l'employeur, le bureau préféré. Avec trois faits de plus dans le profil (pays
du lycée, emploi, source) : 20, dont 3 lus par le modèle et « à vérifier ». Avec un profil
complet (mois compris), il ne reste de requis que deux questions qu'aucun profil ne dit
(« quand as-tu connu HRT », le bureau préféré) ; une fois répondues et retenues : plus aucune
(`WholeFormTests`). Le premier formulaire d'un compte demande donc plus qu'avant ; les suivants,
moins — et plus rien n'y est faux.

## 3. Réponses retenues

- **Panneau** : une réponse qu'elle a donnée elle-même (saisie, liste, ou solution cliquée)
  reste visible dans un groupe « Tes réponses », avec « Retenir pour mes prochaines
  candidatures » ; une fois retenue : « Retenue pour tes prochaines candidatures. · Oublier ».
  Une réponse propre à l'employeur le dit (« … chez Pinterest ») et ne vaudra que pour lui.
- **Ce qui est propre à l'employeur** (`retained.employer_scoped`) : un proche qui y
  travaille, y avoir déjà travaillé / postulé / passé un entretien, et toute question qui le
  nomme — en toutes lettres ou par ses initiales en capitales (« HRT »).
- **Deux usages côté cerveau** (`scraper/apply/retained.py`) : une réponse qui dit un fait du
  profil le complète là où il est muet (le mois choisi une fois dans un bloc « Education » vaut
  pour tous les formulaires) — le profil passe toujours devant, et une option choisie dans une
  liste n'est pas prise pour le fait lui-même (« Europe » n'est pas un pays), sauf mois et
  années ; sinon la même question (même libellé) reçoit la même réponse, seulement si elle
  s'écrit telle quelle dans la liste.
- **Le compte du propriétaire** : son profil est un fichier local que l'app ne peut pas écrire.
  Ses réponses retenues vont dans la même table, que son worker (Mac) lit comme celui du cloud.
  Son fichier passe devant.
- **Jamais retenu** : une réponse sensible (diversité, identité, droit au travail, pronoms),
  une case de consentement, un document, un texte rédigé. Triple garde, sur le libellé de la
  question : l'app ne le propose pas (`retainRow`), la base le refuse (contrainte de la
  migration 116), le cerveau ne le rejoue pas (`retained._open`). C'est LE MÊME motif aux trois
  endroits, et un test le prouve (`OneRuleInThreeLanguagesTests`).
- **Une réponse retenue puis corrigée est oubliée** (elle ne serait plus sa réponse, et serait
  rejouée « sûre » ailleurs) ; le panneau lui propose de retenir la nouvelle.
- **Un mois n'est lu que dans un mois** : « September 2028 », retenu pour une date à plein
  temps, ne devient jamais le mois du diplôme.
- **Réglages › Copilote › Réponses retenues** : la liste, et « Oublier ».

Écart assumé avec le brief (« proposé à l'enregistrement dans son profil ») : la réponse n'est
pas écrite dans `apply_profile` mais dans une table à part, qui complète le profil à la lecture.
Raison : un seul chemin pour tous les comptes, propriétaire compris, et une réponse donnée à
une liste n'est pas toujours le fait (voir « Europe »).

## 4. Questions de diversité

- Réglages › Profil candidat › « Questions de diversité » : genre, origine, hispanique ou
  latino, ancien combattant, handicap. Chaque liste commence par « Non renseigné » ; « Ne pas
  répondre » est une réponse parmi les autres.
- Sans réponse : la question est « à toi » dans le panneau (« Pas de réponse enregistrée.
  Réponds ici, ou une fois pour toutes dans Kairo › Réglages › Questions de diversité. »), avec
  les options de la page. Rien n'est écrit à sa place.
- Mêmes garanties : chiffré avant d'être écrit (`apply_profile_secret`), jamais dans un prompt
  (gardes inchangées de `fill.judged` / `_guarded`), jamais dans `copilot_answer`.
- **Comptes existants** : avant le 13/10, Réglages écrivait « ne pas répondre » partout sans
  rien demander. Le chiffré porte maintenant une marque (`eeo_explicit`) ; sans elle, un « ne
  pas répondre » n'est plus lu comme une réponse (app et worker), les autres réponses restent.
  Ces comptes verront donc « Non renseigné » là où ils n'avaient rien choisi.
- **Remplie à fond** : la même réponse se retrouve sous d'autres mots (« Male » / « Man »,
  « White » / « White (Not Hispanic or Latino) »), seulement si UNE seule option la dit ;
  « Cisgender man » ou « East Asian » ne sont pas devinés (`profile._EEO_SAME`). Une option qui
  en dit plus que sa réponse (« … Not Hispanic or Latino ») n'est choisie que si elle a répondu
  « non » à « hispanique ou latino ».
- **Compte du propriétaire** : son `apply/profile.yaml` (bloc `eeo`) est lu tel quel, comme
  avant. Le modèle `apply/profile.example.yaml` ne propose plus de refus par défaut.

## 5. Champs de profil

| Fait | Clé | Réglages | Planificateur |
|---|---|---|---|
| Mois de début des études | `education.start_month` | Études | bloc « Education » (mois) |
| Mois prévu du diplôme | `education.graduation_month` | Études | bloc « Education », listes de dates, date à plein temps ; « June 2028 » quand la question demande une date |
| Lycée : nom, pays, année | `education.high_school*` | Lycée | règles existantes (nom / pays / année) |
| Fin du semestre | `availability.semester_end` | Stage d'été | `_day` : champ libre « à vérifier », ou l'option d'une liste de dates qui la contient |
| Reprise des cours | `availability.next_semester_start` | Stage d'été | idem |
| Source habituelle des offres | `application.heard_from` | Questions fréquentes | « How did you hear about… », « How did you find this job? » (pas « When… », pas « Where did you learn to code? ») ; passe avant la règle « LinkedIn » |
| Proche chez l'employeur | `application.relative_at_employer` | Questions fréquentes (« Me demander à chaque entreprise » par défaut) | Oui / Non du profil, seulement quand la question parle d'un proche qui TRAVAILLE chez l'employeur (pas d'un proche dans l'administration ou chez un client) ; sinon à toi, retenu pour cet employeur |

**Conflit signalé** : la spec du copilote (§ 7.2) interdit toute clé de famille dans le profil
(`_FORBIDDEN_KEY`). La demande du 13/10 l'emporte, au plus étroit : un oui / non, jamais un nom
ni un lien ; la garde reste en place pour tout le reste.

## 6. Le bug du choix multiple (point 4)

Le test demandé sur le banc Greenhouse (`extension/bench/multi-replace.spec.ts`, vrai
formulaire Monzo, dont les questions démographiques sont des listes multiples comme celles de
HRT) est **vert sans rien changer** : le pilote react-select remplace bien. La cause était plus
haut, reproduite par `extension/tests/e2e/multi-replace.spec.ts` (même vrai formulaire, vraie
extension, vraies fonctions de l'app) :

- la réponse d'une question sensible fermée n'était gérée que comme un texte ; une liste
  d'options (choix multiple) était effacée du dossier à la correction (`sanitizeDossier`) et à la
  re-préparation (`planner._carry`). Le panneau ne retenait donc pas le clic, et la page
  gardait l'ancienne pastille ;
- dans la page, une liste multiple AJOUTE ce que la personne choisit à ce que le copilote y
  avait écrit.

Désormais : le dossier garde la ou les options (`sensitiveValue`) ; « ne pas répondre » ne va
avec aucune autre réponse — dans le panneau (`toggled`) comme dans la page, où l'agent retire
ce qu'IL avait écrit (jamais ce qu'elle a choisi) ; une réponse retirée dans le panneau quitte
aussi la page (elle serait partie à l'envoi).

## 7. Migration à appliquer (Cowork)

Une seule : **116** (`supabase/migrations/116_copilot_answer.sql`) — table `copilot_answer`.
(Le brief donnait 115 comme premier numéro libre ; elle a été prise entre-temps par la Capture,
PR #35, fusionnée le 13/10 : `115_capture_job.sql`. La mienne est donc la 116. Les PR ouvertes
n'en prennent pas d'autre : #36 utilise la 107.)
Additive, rejouable, testée sur Postgres local (`scraper/tests/test_copilot_answer_db.py`, deux
comptes). Retour arrière : `supabase/rollback/116_copilot_answer_down.sql`.

Ordre : 116 → fusion → déploiement de l'app → les workers Railway suivent main → extension à
reconstruire ET recharger (version inchangée, 0.3.0). Sans la 116, rien ne casse : « Retenir »
répond 503 avec une phrase, la liste de Réglages dit qu'elle n'existe pas encore, les workers
remplissent sans réponses retenues.

## 8. À confirmer par Ben, ce qui n'est pas fait, ce qui est incertain

**À confirmer.** Le brief dit « seules les correspondances d'interprétation restent à
vérifier ». Je l'ai lu au sens large : le modèle ne répond plus à AUCUNE liste sans fait du
profil à lire — y compris des déclarations Oui / Non qu'il proposait depuis le 09/10 (« Are you
able to perform the essential functions of this role? »). Elles sont maintenant « à toi », et
retenues si tu le demandes. Lecture étroite possible : ne retirer du modèle que les faits
(dates, écoles, employeurs, provenance, proches, bureaux) et lui laisser les déclarations. Elle
remplirait plus au premier passage, au prix de réponses plausibles mais non vérifiées. À toi de
trancher ; revenir à la lecture étroite est un changement local (`fill.judge`).

**Pas fait, ou limité.**

- Une réponse de diversité donnée dans le panneau ne se retient pas depuis le panneau : elle se
  règle dans Réglages (le panneau le dit). Choix délibéré : pas de nouvelle route qui écrit le
  chiffré.
- La garde « jamais retenu » est un motif sur le libellé : large (droit au travail, identité,
  diversité, âge, casier), mais un libellé inédit peut lui échapper. La réponse serait alors
  dans `copilot_answer` en clair sous la RLS du compte — jamais dans un prompt, jamais chez un
  autre compte.
- Une réponse retenue ne se rejoue qu'à libellé identique (à la casse et à la ponctuation
  près), et jamais sur un formulaire inconnu (mode générique : périmètre réduit).
- La fiche de l'app (hors copilote) : corriger une réponse retenue y retire la marque, mais pas
  la ligne retenue (seules les routes du copilote l'oublient) ; et une question sensible à choix
  multiple y montre ses options à la suite, sans pouvoir les éditer séparément.
- L'exécuteur du cloud (`apply_runner`, essai à blanc) ne saisit qu'une réponse sensible : avec
  plusieurs options il n'en saisit aucune et signale le champ.
- « Réponses retenues » dans Réglages : la liste remplie n'a pas été vue à l'écran (le mode
  démonstration n'a pas de session) ; vus : l'état sans session et le reste de la page, en 1440
  et 390.
- Adaptateur Eightfold (Millennium) : hors de ce chantier.
- Une question qui nomme l'employeur par un sigle qui n'est pas ses initiales n'est pas
  reconnue comme propre à lui.
- Noms : `fill.judge` / `judged` ne « jugent » plus, ils lisent un fait. Gardés pour ne pas
  renommer vingt appels dans cette PR.

## 9. Vérifications

| Quoi | Résultat |
|---|---|
| Scraper : `ruff check`, `pytest` | vert : 1 342 tests, 262 sous-tests (421 ignorés : tests de base sans Postgres local) ; dont 35 nouveaux dans `tests/test_copilot_asks.py` |
| Migration 116 sur Postgres local (stub auth), deux comptes | vert : 19 tests (`test_copilot_answer_db.py`) + 39 des tables voisines du copilote ; migration rejouée deux fois, retour arrière joué |
| App : `npm test`, `tsc`, `eslint`, `next build` | vert : 600 tests, typage, lint et build sans avertissement |
| Extension : unitaires, page, bout en bout, banc (Playwright) | typage et 83 unitaires verts ; Playwright : 233 sur 234 à chaque passage complet, **1 échec intermittent** — voir sous le tableau |
| Banc : contrôles justes du premier coup | Greenhouse 188 / 188 (14 témoins), Lever 34 / 34, Ashby 18 / 18 ; 0 valeur fausse dans un champ sûr |
| Réglages à l'écran (mode démonstration) | 1440 et 390 : pas de débordement, aucune erreur de console, valeurs relues après rechargement |
| Panneau à l'écran | captures `panneau-retenir.png` / `panneau-retenue.png` (test `retain.spec.ts`), contrastes et noms accessibles vérifiés par le test |

**L'échec intermittent, dit tel quel.** Dans la suite Playwright complète (6 minutes), un des
trois tests `witnesses-consent.spec.ts` échoue une fois par passage, sur un témoin différent
(Cloudflare, puis JetBrains) : le remplissage reste « blocked ». Cet état est posé au démarrage
de l'agent, quand le formulaire n'est pas prêt à temps (`agent.ts`, `adapter.ready()`), avant
tout relevé — un chemin que cette branche ne touche pas. Rejoué seul : 12 passages sur 12
verts. Je ne l'ai pas reproduit hors de la suite complète, donc pas expliqué avec certitude ;
le test écrit maintenant la raison et la suite des appels quand il échoue. Les tests de
l'extension ne sont pas dans la CI GitHub.

## 10. Relecture (`mp-code-review`) : deux axes, avant la PR

Deux relecteurs indépendants ont lu le diff, l'un contre les règles du dépôt, l'autre contre le
brief. Chaque constat a été reproduit par un test rouge avant d'être corrigé.

**Standards** — 1 violation, 4 bugs, 7 jugements.
- Violation : la garde de `copilot_answer` laissait passer « allowed to work », « green card »,
  « marital status », « Sexe ». → motif élargi, identique partout.
- Bugs : mois du diplôme déduit d'une date à plein temps retenue ; plafond de 500 qui refusait
  un remplacement (déclencheur « avant insertion » et upsert) ; réponse retenue périmée après
  correction ; « White (Not Hispanic…) » choisi sans lire « hispanique ». → les quatre corrigés.
- Jugements suivis : liste des mois en double, règle « proche » en double, panne de lecture
  muette dans le worker, section `availability` admise sans usage, faits du 13/10 sans nom dans
  le panneau. Laissés, dits au § 8 : les noms `judge` / `judged`, `retained.py` qui lit des
  fonctions internes de `fill.py`, le nombre 500 écrit à plusieurs endroits.

**Spec** — 3 implémentations fausses, 1 point partiel, 1 lecture à confirmer.
- Faux : mes règles « proche » et « provenance » attrapaient des questions voisines (« related
  to a government official » → « No ») ; date inventée par la rétention (le même que plus
  haut) ; sensible retenu en clair (« person of color », « legally permitted to work »). → les
  trois corrigés.
- Partiel : « currently a student? » répondait « No » sans école au profil (règle d'avant ce
  chantier). → corrigé.
- À confirmer : la lecture large du brief (§ 8).

## 11. Skills

| Skill | Invoquée | Ce qu'elle a changé |
|---|---|---|
| `mp-tdd` | oui, avant tout code | Un test rouge par devinette constatée, sur le vrai formulaire de l'envoi, avant de toucher au cerveau ; tests aux interfaces (`copilot.resolve`, routes, base), jamais sur des fonctions internes ; le test du banc a montré que le pilote n'était PAS en cause, ce qui a déplacé le correctif du multi-select. Écart : la skill demande de faire confirmer les interfaces testées avant d'écrire ; je ne t'ai pas arrêté pour ça, le brief les fixait. |
| `ux-copy` | oui, avant les textes | Une seule forme pour une question posée : ce que le profil ne dit pas, puis quoi faire (« Ton profil ne dit pas le mois de fin de tes études : choisis-le ici. ») ; un verbe en tête du geste (« Retenir pour mes prochaines candidatures »), son état ensuite (« Retenue… · Oublier ») ; « Non renseigné » partout plutôt qu'un second mot ; « Ne pas répondre » comme réponse et non comme état vide. |
| `mp-code-review` | oui, avant la PR | § 10 : huit défauts réels trouvés et corrigés, dont deux qui auraient écrit une réponse fausse ou gardé une réponse sensible en clair. |

Skills écartées : `prelaunch` — rien n'est mis en ligne par cette session ; à lancer avant le
déploiement, la PR touche une table par compte et un écran de Réglages. Skills de design
(`impeccable`, `no-slop-ui`…) : les écrans touchés reprennent les composants et les styles
existants de Réglages et du panneau, sans nouvelle mise en page.
