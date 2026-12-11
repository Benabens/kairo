# Écrire depuis un client sans élicitation : aperçu, `confirme`, `annuler`

Chantier `mcp-confirme`, décision de Ben du 04/11/2026. Code : `src/core/confirmation.ts` (le mode,
ce qui est publié, l'aperçu), `src/core/interaction.ts` (`argumentBroker`, `PreviewSignal`),
`src/kairo/annulation.ts` (le journal et l'annulation), migration `201_mcp_undo`.

## 1. Le problème

Les outils d'écriture demandaient leur confirmation par élicitation (un formulaire que le client
affiche). Cowork n'a pas d'élicitation : le 04/11, six appels à `changer_etape` ont donné six erreurs
(`client_incompatible` en 2025-11-25, `-32021` en 2026-07-28). Aucune écriture n'était possible.

## 2. La règle (décision de Ben)

1. **Kairo lit les capacités du client** à chaque requête : `initialize` en 2025-11-25, `_meta`
   en 2026-07-28 (`confirmationMode`). Un client **avec** élicitation (formulaire) garde le
   comportement d'avant, sans changement : Kairo pose la question, l'argument `confirme` n'est ni
   publié ni lu (le passer ne saute pas la question).
2. Un client **sans** élicitation voit chaque outil d'écriture (`readOnlyHint: false`) avec un
   argument `confirme` en plus :
   - sans `confirme: true`, l'outil s'arrête à sa question. Kairo rend alors un **APERÇU**, ce
     qu'il fera en mode « essai à blanc » : quoi, sur quelles lignes, avant → après. Ce n'est
     jamais une erreur, et rien n'est écrit ;
   - la description publiée dit au modèle de montrer l'aperçu, d'obtenir l'accord explicite de la
     personne **dans la conversation**, puis de rappeler avec les mêmes arguments et
     `confirme: true`. Les instructions du serveur disent la même chose (`bootstrap.ts`) ;
   - seul le booléen `true` confirme. Un texte « true », `1` ou « oui » donne seulement l'aperçu ;
   - l'`outputSchema` publié devient « la sortie de l'outil OU un aperçu » (`anyOf`), ce qui permet
     à un client qui valide `structuredContent` (le SDK officiel) d'accepter les deux.
3. **Chaque écriture rend un jeton d'annulation** (`annulation: { jeton, expire_le }`, ou `null`).
   L'outil `annuler(jeton)` défait cette écriture, et seulement elle :
   - il passe par le même aperçu, puis la même confirmation ;
   - la table est `mcp_undo` (201), avec un jeton par compte, la RLS `(select auth.uid())`, le
     paywall restrictif, et une validité de **7 jours** (plafond posé par la base) ;
   - un jeton ne sert qu'une fois : une fois clos, il est immuable ;
   - le journal ne garde que de quoi revenir en arrière. Ce qui a été ÉCRIT n'y figure que par son id
     et une empreinte sha256 (une note, une réponse, un code, un échange ajoutés n'y sont jamais en
     clair). Ce qu'il faut REMETTRE y est : les valeurs d'avant des colonnes modifiées (une ancienne
     coordonnée d'un contact, par exemple), et la carte retirée par `retirer_du_pipeline`. Ce sont les
     données du compte, lisibles par lui seul, et effacées à l'échéance. Le journal du serveur
     (`ctx.log`) ne reçoit aucun contenu.

4. **Écriture « solo » (Entretiens v2, 16/11, brief de Ben)** : un outil marqué `solo` (raison
   écrite, ≥ 20 caractères, dans sa définition) n'est **jamais** confirmé — ni élicitation, ni
   argument `confirme` publié — et doit rendre `annulation`. Liste fermée, gardée par
   `confirmation-e2e.test.mts` : `noter_reponse` (noter sa réponse est le geste même de la séance
   d'entraînement ; vingt questions ne valent pas vingt accords) et, depuis le 17/11 (brief
   « Leviers alimentables par le MCP »), `ajouter_veille`, `modifier_veille`, `retirer_veille` (une
   fiche privée de la veille du compte, sans effet ailleurs) ; depuis le 24/11 (brief « Mon cours
   carrière »), `ecrire_cours` (compléter son cours pendant la séance, qui ne touche que ses cours) ;
   depuis le 26/11 (brief « Mes compétences »), `ajouter_au_cours` (un ajout daté sous son cours,
   qui ne réécrit rien). `creer_sujet` et `relier_sujet` restent confirmés.
   Détail : `docs/entrainement.md`.

Les garde-fous ne changent pas : RLS, paywall vérifié avant la question, `rateLimit` (`mcp_write`),
règles `planStep` / `planLink` / `planTestDone` copiées par `npm run sync:link`. Aucun outil n'envoie
quoi que ce soit.

## 3. Les questions à choix

Quand Kairo doit faire choisir la personne (à quelle candidature rattacher un entretien, quelle fiche
du Réseau correspond à un contact), un client sans élicitation reçoit `statut: "question"` avec
`choix` : le libellé de chaque réponse et **les arguments à ajouter** pour la donner. Par exemple,
`candidature_id` / `sans_candidature: true` pour `ajouter_entretien`, ou `contact_id` /
`nouvelle_fiche: true` pour `ajouter_contact`. Ce dernier n'accepte qu'une des fiches proposées. Une
question sans `choix` reste une erreur `client_incompatible` / `-32021` : chaque question posée par
un outil d'écriture en a un. Le moteur rend la question avant l'aperçu : la personne choisit, puis
confirme.

Une exception : un « poste à terminer » proposé par le Réseau (changement de poste) **n'est jamais
appliqué** sans élicitation, car `confirme` ne coche que la confirmation. L'aperçu le dit (« inchangé,
à terminer depuis sa fiche dans l'app »).

## 4. L'annulation : ce qu'elle garantit

Le journal (`Journal` → `Unite` → `ops`) est noté pendant l'écriture. Une unité correspond à un
objet que la personne reconnaît : une carte, un entretien, une capture, un contact. Les opérations
inverses sont les suivantes :

| inverse | quand | garde (vérifiée AVANT d'écrire quoi que ce soit) |
|---|---|---|
| `supprimer` | une ligne créée | `updated_at` final, ou empreinte des colonnes écrites (table sans `updated_at`) ; carte **intacte** (règle de l'Annuler du Courrier, 176 : ni étape, ni note, ni entretien, ni copilote, ni formulaire, ni échéance) ; **sans enfants** (rien n'y a été rattaché depuis : exercice, réponse, capture, fiche du Réseau…) ; offre privée gardée si une autre carte, un CV adapté ou une page de recherche la référence |
| `restaurer` | une ligne modifiée | les colonnes écrites seulement, avec les valeurs lues AVANT l'écriture ; `updated_at` (ou empreinte) inchangé depuis |
| `recreer` | une ligne retirée (`retirer_du_pipeline`) | même id, même `created_at` ; refusée si l'offre est déjà de retour dans le Pipeline |
| `annuler_travail` | une préparation mise en file | `apply_job_cancel` tant qu'elle est en file |

Les unités sont indépendantes : une unité qui a bougé est laissée telle quelle et dite (« a bougé »),
pendant que les autres s'annulent (`partielle`). Dans une unité, c'est tout ou rien : toutes les
gardes sont vérifiées, puis les inverses sont appliqués en ordre inverse. Les issues possibles sont
`annulee`, `deja_defaite`, `a_bouge` et `erreur`. Une base sans la 201 fonctionne quand même :
chaque écriture rend `annulation: null`, et `annuler` répond `inconnu`. Un journal que `annuler` ne
saurait pas relire n'est jamais enregistré.

Ce qu'une annulation ne défait pas :

- les effets de déclencheurs qui ne sont pas de l'outil (le copilote clos par la 121 quand la carte
  quitte « Repéré ») ;
- la préparation d'un propriétaire (`llm_job`), qui ne reçoit pas de jeton.

**Écritures sans jeton**, chacune avec sa raison (liste `SANS_JETON` du test du registre : un nouvel
outil d'écriture sans `annulation` casse le test tant qu'il n'y est pas inscrit, avec sa raison) :

| outil | pourquoi pas de jeton |
|---|---|
| `annuler` | c'est l'annulation |
| `appliquer_corrections_cv` | son inverse existe : `annuler_corrections_cv` (règle de l'app : une ligne changée depuis reste) |
| `annuler_corrections_cv` | c'est déjà le retour arrière d'`appliquer_corrections_cv` |
| `lancer_jury`, `demande_jury` | lancent une passe d'IA : le quota est consommé, et la base efface les décisions précédentes |
| `ajouter_a_la_ligne` | la fiche de la ligne s'en sert aussitôt : retirer la source laisserait la fiche citer un absent |
| `pdf_cv_adapte` | remplace le PDF par la version actuelle, toujours recomposable |

Les outils de Mon CV (#128, fusionnés pendant ce chantier) suivent la même confirmation :
`decider_jury` ne demandait rien (« ses choix, réversibles ») et `appliquer_corrections_cv` / `annuler_corrections_cv`
prenaient leur propre `confirmer: true`. Sans élicitation, cela donnait une écriture immédiate ou une
erreur de validation. Les trois passent maintenant par la question commune (aperçu sans aucun texte du
CV), et `decider_jury` rend un jeton qui remet les décisions d'avant, telles qu'en base.

## 5. Les nouveaux outils

- **`retirer_du_pipeline(candidature_id)`** : il ne s'applique qu'à une carte **« Repéré » jamais
  touchée**, avec la règle « intacte » ci-dessus, ni candidaté, ni soumis, ni préparation. Sinon
  c'est un refus clair, avec sa raison, et la suggestion `changer_etape` (« Sans suite »). Le
  mécanisme est celui de l'app (« Retour dans l'Inbox », `store.restoreToInbox` →
  `removeApplication`) : la ligne est supprimée, et sa timeline part avec elle par cascade. Rien
  n'est perdu sans recours : pendant 7 jours, `annuler` la recrée à l'identique (même id, même
  `created_at`, mêmes activités). L'offre revient dans l'Inbox.
- **`ajouter_offre(url, titre?, entreprise?, lieu?, espace?)`** : **le serveur ne lit jamais
  l'adresse**, il ne fait aucun `fetch`, et un test le garantit. Une annonce que le catalogue
  reconnaît par sa clé (`kairo_find_offer_by_url`, 096 → `kairo_url_key`) est rattachée, puis mise
  dans la Wishlist. Sinon Kairo crée une **offre privée**, comme « Ajouter une offre » de l'app
  (`persistManualOpportunity` : `custom:manual`, `added_by`, empreinte `manual:<compte>:…`) : il
  faut alors le titre et l'entreprise que donne la personne. LinkedIn n'est jamais lu. Aucune
  `source_request` n'est déposée. Une annulation retire la carte, puis l'offre privée si plus rien
  ne la référence.
- **`changer_etape_lot(candidature_ids[≤ 25], etape)`** : un seul aperçu regroupé, une seule
  confirmation, un résultat ligne par ligne (`deplacee`, `deja_a_cette_etape`, `introuvable`,
  `conflit`, `erreur`) et **un seul jeton** pour tout le lot. Si l'abonnement manque en cours de
  route, le lot s'arrête et le reste est marqué `erreur`.
- `inbox(...)` n'est pas ici : il vient du chantier `inbox-file` (PR #130).

## 6. Tests

- `src/capabilities/tools/confirmation-e2e.test.mts` est le critère de fin. Il passe par le vrai
  moteur et utilise un client sans élicitation (2026-07-28, et le client du SDK en 2025-11-25, qui
  valide `structuredContent`). Pour chacun des trois cas — passer une carte en Candidaté, retirer
  une carte jamais envoyée, ajouter une offre par son adresse — il suit le chemin aperçu →
  `confirme: true` → `annuler` → `deja_annulee`. Il vérifie aussi la garde « a bougé », le lot,
  la base sans la 201 et le jeton d'un autre compte. Il fait ensuite le même parcours avec un
  client AVEC élicitation : comportement inchangé, `confirme` ignoré. Enfin, il contrôle que chaque
  outil d'écriture déclare `annulation`.
- `src/capabilities/tools/annulation-entretiens-reseau.test.mts` couvre l'annulation de chaque
  écriture des Entretiens et du Réseau :
  - entretien créé, rattaché, test passé (carte, étape et échéance remises) ;
  - entretien qui porte des exercices (jamais emporté) ;
  - rattacher / détacher, mise à jour, exercices un par un, réponse, capture (la ligne et l'image) ;
  - contact créé avec son organisation, fiche ayant reçu un échange (jamais emportée) ;
  - lier, modifier, noter un échange (la fiche revient à l'identique) ;
  - fiche retouchée ailleurs (refus).
- `mcp/sql/201_mcp_undo.test.sql` teste la base, sur Postgres local : champs posés par la base,
  plafonds, immuabilité, fermeture unique, RLS à deux comptes, paywall restrictif, aucun droit pour
  `anon`.

## 6 bis. Écrire sans confirmation (réglage du compte, 16/11)

Le 16/11, un agent Cowork a voulu poser 3 entretiens et un lot d'étapes : 4 confirmations restées
sans réponse 4 min, rien d'écrit. Ben : « tout ça devrait être fait solo par le MCP ». D'où un
troisième mode, `aucune`, **choisi par la personne dans l'app** (jamais par l'IA).

- **Réglage** : `public.mcp_preference.confirm_writes` (migration `220_mcp_preference`), une ligne
  par compte, `true` par défaut. La base refuse de l'écrire à un jeton OAuth MCP (`client_id` dans
  les claims) : il se lit sous le MCP, il ne s'écrit que depuis une session de l'app. Lecture :
  `src/kairo/preference.ts`, cache 60 s par compte. Absence de ligne, base sans la 220, compte sans
  abonnement ou erreur → **confirmer**.
- **Ce qui change en `aucune`** : chaque écriture **annulable** (sortie à `annulation`) s'exécute au
  premier appel. Pas de question (même avec élicitation), pas d'argument `confirme` publié, la
  description finit par `AUCUNE_MODE_NOTE` (« l'appel écrit aussitôt… seulement si la personne l'a
  demandé »). Le texte rendu ajoute un bloc `ÉCRIT SANS CONFIRMATION (réglage du compte) — annulable
  7 jours : annuler jeton …` suivi de ce qui a été fait (la question qu'on aurait posée, avant →
  après ligne par ligne) ; `_meta["app.kairocareer/confirmation"] = "aucune"`. `structuredContent`
  reste celui de l'outil.
- **Ce qui ne change pas** : les 7 écritures **sans jeton** (§ 4 : `annuler`, `appliquer_corrections_cv`,
  `annuler_corrections_cv`, `lancer_jury`, `demande_jury`, `ajouter_a_la_ligne`, `pdf_cv_adapte`) gardent le
  mode du client : ce qui ne se défait pas se confirme toujours. Une **question à choix** (§ 3) reste
  posée : Kairo ne choisit jamais à la place de la personne. Paywall, RLS, `mcp_write`, aucun envoi.
- **Schéma publié et cache** (choix fait ici) : `tools/list` suit le mode du compte, lu à chaque
  liste ; en 2026-07-28 la liste est mise en cache **60 s** au plus (au lieu de 5 min). Un client
  2025-11-25 garde sa liste toute la session : après un changement de réglage, le schéma peut
  retarder d'une conversation. C'est sans danger parce que `confirme` est **toujours** accepté et
  retiré des arguments d'un outil d'écriture, et que c'est le mode lu **à l'appel** qui décide :
  repasser à « confirmer » rend un aperçu dès l'appel suivant, quel que soit le schéma que le client
  a gardé. Écarté : publier `confirme` partout « ignoré en mode aucune » (le modèle aurait continué
  à demander une confirmation inutile, ce que Ben ne veut plus).
- **Tests** : `src/capabilities/tools/confirmation-aucune.test.mts` (11 : trois modes, écriture sans
  jeton toujours confirmée, question à choix, client du SDK qui valide `structuredContent`, client
  avec élicitation sans question, lecteur qui jette = confirmer, lecteur absent / faux / erreur /
  cache) ; base : `scraper/tests/test_mcp_preference_db.py` (un jeton à `client_id` lit mais
  n'écrit pas, deux comptes, cascade).
- **À faire côté app (brief B)** : l'interrupteur dans Réglages (upsert `mcp_preference` sous la
  session de l'app), texte : « Les assistants connectés écrivent sans te demander à chaque fois ;
  tout reste annulable 7 jours ».

## 7. Décisions prises sans Ben, à confirmer

1. Validité du jeton : 7 jours.
2. `retirer_du_pipeline` supprime la ligne, comme l'app, plutôt que de la marquer ; le retour en
   arrière passe par `annuler`.
3. `ajouter_offre` ne dépose pas de `source_request` : l'adresse n'est jamais lue, la description
   d'une offre privée est remplie plus tard par le worker, et seulement depuis une source du
   registre.
4. Sans élicitation, un « poste à terminer » du Réseau n'est jamais appliqué.
5. La préparation d'un propriétaire (`llm_job`) n'a pas de jeton.
6. Mon CV : `decider_jury`, `appliquer_corrections_cv` et `annuler_corrections_cv` demandent la confirmation commune
   (formulaire avec élicitation, aperçu sans), au lieu de « aucune » et « `confirmer: true` dans
   l'appel ». Pour Claude Code, c'est une case à cocher de plus sur ces trois outils.
7. (16/11) Mode `aucune` limité aux écritures annulables ; questions à choix toujours posées ;
   `tools/list` par compte avec un cache moderne de 60 s (§ 6 bis).
