# Entretiens › Préparation

Préparer une entreprise tour par tour : ce qu'on sait de son recrutement (public, sourcé), ce que
j'y ai fait (privé), mon plan d'entraînement et des exercices pour m'y préparer.

## Public ou privé : la frontière

| Public (même chose pour tous les comptes) | Privé (RLS par compte, migration 143) |
|---|---|
| Catégories, fiches d'entreprise tour par tour, sources, ressources officielles | Mes entretiens, captures, réponses, ce que j'en retiens (142) |
| Exercices inventés du catalogue (`app/src/lib/prep/data/exercises.ts`) | Le tour qu'un de mes entretiens a passé (`interview.prep_round_key`) |
| | Mon plan (`prep_plan`, `prep_plan_item`, `prep_session`), son rappel |
| | Mes tests et essais sur un exercice inventé (`prep_practice`, `prep_attempt`) |
| | Mes exercices « à savoir réexpliquer » (`interview_exercise.ready_at`) |
| | Les exercices inventés sur le modèle des miens (`practice_variant`) |

Le catalogue public vit **dans le dépôt** (relu en PR, comme `scraper/registry.yaml`), jamais en
base et jamais nourri par le contenu d'un compte. Une question réelle d'un test ne va jamais dans
le catalogue, ni dans un exercice inventé pour un autre compte, ni dans un test, une fixture ou
cette doc.

## Les deux niveaux, jamais confondus

- **Vérifié** : confirmé par une source officielle (site de l'entreprise, ou d'une plateforme qui
  parle d'elle), lien et date de lecture ; ou **passé par moi** (un de mes entretiens rattaché au
  tour, état privé).
- **D'après des retours de candidats** : forums, avis. Affiché à part, bord pointillé sur fond
  creusé, mention « Non officiel · d'après des retours de candidats », source et date. Il passe à
  « Vérifié · tu l'as passé » quand je rattache un de mes entretiens à ce tour.

Dans un tour vérifié, les faits rapportés par des candidats restent dans un encadré à part ; un
tour non officiel que j'ai passé garde son résumé dans cet encadré. Sur la page catégorie, un point
commun dit chez combien de fiches il est vérifié, et un tour non officiel est souligné en
pointillé.

Sources : un tour (sauf l'issue, l'offre) a toujours au moins une source, le validateur le refuse
sinon ; un fait non officiel sans lien public s'affiche avec « Aucune source publique trouvée. »

## Ajouter une entreprise

1. Lire ses pages officielles (carrières, page « comment on recrute », FAQ). Noter l'adresse, la
   date de lecture et, quand c'est possible, les mots exacts (≤ 25) qui prouvent chaque phrase.
2. Ajouter une `CompanySheet` dans `app/src/lib/prep/data/companies.ts` et l'inscrire dans
   `COMPANIES` :
   - `key` en slug (`point72`), `categoryKey` d'une catégorie existante ;
   - `aliases` : les noms sous lesquels elle apparaît dans les offres et les entretiens (« Point72
     Asset Management »). Le rapprochement se fait par **égalité** après normalisation
     (`orgNameKey`), jamais par ressemblance ; un même nom ne peut pas désigner deux entreprises ;
   - `rounds` : un tour par étape, `reliability: "official"` seulement avec une source
     officielle ; un tour connu seulement par des forums est `"candidates"` et ne porte que des
     faits `"candidates"` ;
   - `practiceTags` : les familles d'exercices inventés qui préparent le tour (il en faut au
     moins un par famille citée) ; `explainOwnTest: true` pour un tour qui revient sur le test ;
   - `period` (+ `opensOn` au format `MM-JJ`) seulement si une source officielle donne la
     période ; sinon le rappel se déduit de mes données (voir plus bas).
3. Si elle figurait comme simple membre d'une catégorie, la laisser dans `members` : la fiche
   prend le pas.
4. `cd app && npx tsx --test src/lib/__tests__/prep-catalog.test.mts` : le test « le catalogue
   livré ne pose aucun problème » passe le catalogue au validateur (`prep/validate.ts`) et cite
   chaque écart (source sans https, date future, officiel sans source officielle, alias partagé,
   tour sans exercice…).
5. Mettre à jour `READ` (date de lecture) si on relit toutes les pages.

Une entreprise **sans fiche** hérite de sa catégorie : sa page dit « Pas encore de fiche » et
montre la définition de la catégorie et ses exercices.

## Ajouter une catégorie

Un objet `Category` dans `app/src/lib/prep/data/categories.ts` : `definition` (ce qui la
définit, pas une affirmation sur un processus), `members` (clé, nom, alias), `practiceTags`,
`planSuggestions`. La page catégorie calcule seule « ce qui est commun » (les types de tour
présents dans toutes ses fiches, deux fiches au moins) et montre les différences entreprise par
entreprise.

## Ajouter un exercice inventé (catalogue public)

Dans `app/src/lib/prep/data/exercises.ts`, avec sa solution de référence dans
`app/src/lib/__tests__/prep-solutions.mts`. `prep-exercises.test.mts` vérifie, avec le même
harnais que « S'entraîner », que la solution passe les tests d'exemple et que le code de départ
les fait échouer. Une clé ne commence jamais par `v-` (réservé aux variantes privées). Un exercice
est **inventé** : jamais la reformulation d'une épreuve réelle.

## D'où viennent les informations publiques (lues le 20/10/2026)

| Entreprise | Officiel | Retours de candidats |
|---|---|---|
| Millennium | mlp.com/careers/students ; amplifyme.com (accueil, Quantify, Finance Accelerator) | QuantNet (fil Quant Modeling Intern, 18-20/10/2025), Wall Street Oasis (retours de 2024 et 2025 : stage QR, ingénieur logiciel, stage Quant Dev), Glassdoor (Millennium ; stage QR, dont le retour du 10/10/2026 sur le test) |
| Citadel | citadel.com — « Our quantitative research interview process » | — |
| Balyasny | bamfunds.com/careers/internships | — |
| Jane Street | janestreet.com/trading-interviews, janestreet.com/join-jane-street/interviewing | — |
| Optiver | optiver.com — FAQ recrutement Europe (11/06/2026), « How we hire… in 5 steps » (2022) | — |
| IMC | imc.com/eu et imc.com/us — recruitment process | — |

La fiche Millennium dit, dans « Bon à savoir », qu'AmplifyME affiche Millennium parmi ses
partenaires (fait officiel d'AmplifyME) et qu'un candidat de 2025 relie un test d'AmplifyME au
recrutement d'une équipe (non officiel). Elle ne dit **pas** que le test en ligne de Millennium se
passe sur Quantify : ce n'est écrit nulle part publiquement. Pour moi, ce lien est « vérifié »
seulement par mon propre entretien, en privé (« Ton test : plateforme · langage · durée »).

Trois faits non officiels de Millennium viennent de la description du processus donnée le
20/10/2026 (brief, « d'après des retours de candidats ») sans lien public retrouvé : « souvent des
questions sur ton test », « ML et statistiques appliquées », « marché ». Ils sont affichés avec
« Aucune source publique trouvée. » ; les durées et la visio de cette description, introuvables,
ne sont pas reprises. Les exemples de questions de cette description, qui parlent du test lui-même,
ne sont jamais dans le catalogue.

Exclus : tout site qui vend de l'aide aux tests ou publie des copies d'épreuves (programhelp.net,
quantvault.org), les guides dont les questions sont écrites par le site lui-même et non des retours
(know-quant.com, dataford.io), et tout contenu capturé par un compte.

## Le rappel avant la saison suivante

`reminderFor` (`app/src/lib/prep/logic.ts`) : ouverture officielle (`opensOn`) moins 14 jours ;
sinon la date de mise en ligne de mon offre chez eux + 1 an − 14 jours ; sinon mon test + 1 an −
30 jours − 14 jours ; reporté à l'année suivante s'il est passé. Il entre dans « À faire »
d'Aujourd'hui 7 jours avant, avec un lien vers la fiche de l'entreprise.

## Exercices inventés sur le modèle des miens (privés)

Script local, **réservé au propriétaire** : l'IA tourne sur son abonnement Claude (`claude-cli`,
jamais un backend facturé), sous sa session (RLS), et les variantes vont dans `practice_variant`,
visibles de lui seul. Le contenu de ses exercices part dans le prompt de SON CLI, jamais dans un
prompt partagé ni pour un autre compte.

```bash
cd scraper
uv run python practice_variants.py --compte <e-mail du propriétaire> --entreprise Millennium --env-file ../app/.env.local --essai   # ce qui serait fait
uv run python practice_variants.py --compte <e-mail du propriétaire> --entreprise Millennium --env-file ../app/.env.local          # 1 variante par exercice
```

Options : `--entretien <id>` (répétable), `--par-exercice N`. Une variante n'est gardée que si :
- elle ne reprend ni le titre, ni le nom de la fonction, ni une suite de 6 mots de la consigne ;
- la solution du modèle passe ses tests d'exemple et le code de départ les fait échouer (exécutés
  par `scraper/practice_harness.py`, copie du harnais de « S'entraîner » tenue par
  `interviews-harness.test.mts`).

La solution du modèle n'est jamais enregistrée. Deux essais par variante ; sinon le script dit
pourquoi. Les variantes s'affichent dans le tour que l'entretien d'origine a passé (« Sur le
modèle des tiens »), ou dans « Tes exercices chez … » tant que l'entretien n'est relié à aucun
tour, et se jouent sur `/entretiens/preparation/variantes/<id>`. Le script n'affiche jamais les
mots de l'exercice d'origine (un refus pour copie dit seulement « 6 mots de suite »). L'ouvrir aux
autres comptes (job `llm_job`, quota) reste une décision à prendre.

## Base : migration 143

Additive, rejouable, rollback `supabase/rollback/143_interview_prep_down.sql`. Sans elle, les
pages Entretiens (142) tournent à l'identique ; la Préparation montre le catalogue public et dit
« pas encore disponible » pour ce qui est privé. Tests : `scraper/tests/test_interview_prep_db.py`
(deux comptes, Postgres local) et `app/src/lib/__tests__/prep-rest.test.mts` (PostgREST réel).
