# Copilote — il ne devine plus : il demande, il retient (13/10/2026)

Branche `copilot-q`. Source : le brief de Cowork du 13/10 après le premier vrai envoi de bout en
bout (HRT Data Scientist Intern, Greenhouse : 20 champs justes sur 36, 8 réponses corrigées à
la main). Rien n'est appliqué ni déployé par cette session. Valable pour tous les comptes : rien
n'est écrit pour une personne, une école ou un employeur.

## 1. Ce qui change, point par point du brief

| # | Demande | Cause (prouvée comment) | Ce qui change |
|---|---|---|---|
| 1a | Il devine au lieu de demander | Deux mécanismes : des règles qui supposaient (« le plus courant » : septembre / juin ; « j'ai supposé juin » pour la date à plein temps) et un modèle à qui l'on disait « réponds à TOUT, même quand les faits ne disent rien ». Tests rouges sur le VRAI formulaire de l'envoi, un par devinette (`scraper/tests/test_copilot_asks.py`) | Un fait sur la personne n'est jamais deviné. Mois et dates : la question est « à toi », avec sa raison et les options de la page. Le modèle ne fait plus que DIRE, dans les mots d'une liste, un fait du profil que le code a rattaché à la question (« France » → « Europe ») ; il ne reçoit que ce fait, et sa réponse reste « à vérifier », le fait brut à côté. Sans fait à lire : aucun appel. Voir § 2 |
| 1b | Ce qu'elle répond est retenu | Rien ne retenait une réponse en dehors du dossier de la candidature | « Retenir pour mes prochaines candidatures » sous chaque réponse qu'elle donne dans le panneau ; table `copilot_answer` (migration 115) ; la fois suivante la même question a sa réponse, « sûre », sans être reposée. Voir § 3 |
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
- **Jamais retenu** : une réponse sensible (diversité, droit au travail, pronoms), une case de
  consentement, un document, un texte rédigé. Triple garde : l'app ne le propose pas
  (`retainRow`), la base le refuse (contrainte sur le libellé, migration 115), le cerveau ne le
  rejoue pas (`retained._open`).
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
  « Cisgender man » ou « East Asian » ne sont pas devinés (`profile._EEO_SAME`).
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
| Source habituelle des offres | `application.heard_from` | Questions fréquentes | « How did you hear… » (pas « When… ») ; passe avant la règle « LinkedIn » |
| Proche chez l'employeur | `application.relative_at_employer` | Questions fréquentes (« Me demander à chaque entreprise » par défaut) | Oui / Non du profil ; sinon à toi, retenu pour cet employeur |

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

Une seule : **115** (`supabase/migrations/115_copilot_answer.sql`) — table `copilot_answer`.
Additive, rejouable, testée sur Postgres local (`scraper/tests/test_copilot_answer_db.py`, deux
comptes). Retour arrière : `supabase/rollback/115_copilot_answer_down.sql`.

Ordre : 115 → fusion → déploiement de l'app → les workers Railway suivent main → extension à
reconstruire ET recharger (version inchangée, 0.3.0). Sans la 115, rien ne casse : « Retenir »
répond 503 avec une phrase, la liste de Réglages dit qu'elle n'existe pas encore, les workers
remplissent sans réponses retenues.

## 8. Ce qui n'est pas fait, et ce qui est incertain

- Une réponse de diversité donnée dans le panneau ne se retient pas depuis le panneau : elle se
  règle dans Réglages (le panneau le dit). Choix délibéré : pas de nouvelle route qui écrit le
  chiffré.
- La fiche de l'app (hors copilote) montre toujours UNE réponse pour une question sensible à
  choix multiple ; deux options choisies dans la page s'y lisent à la suite, et la fiche ne sait
  pas les éditer séparément.
- L'exécuteur du cloud (`apply_runner`, essai à blanc) ne saisit qu'une réponse sensible : avec
  plusieurs options il n'en saisit aucune et signale le champ.
- « Réponses retenues » dans Réglages : la liste remplie n'a pas été vue à l'écran (le mode
  démonstration n'a pas de session) ; vues : l'état sans session et le reste de la page, en
  1440 et 390.
- Adaptateur Eightfold (Millennium) : hors de ce chantier. Les nouveaux faits du profil y
  serviront, mais rien n'y est branché ici.
- Une question qui nomme l'employeur par un sigle qui n'est pas ses initiales n'est pas
  reconnue comme propre à lui : sa réponse retenue vaudrait pour toute question au même libellé.
