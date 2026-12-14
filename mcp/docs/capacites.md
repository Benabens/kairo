# Phase 5b — ce que Kairo sait faire, branché sur le MCP (27/10/2026)

Session headless, branche `mcp-capacites`. **Aucune migration** : tout se lit par des tables et fonctions
déjà écrites (142, 143, 150, 152, 155-177, 185, schéma `reseau`), sous la RLS du compte, jamais en
service_role. Une base qui n'a pas encore une migration le DIT (`disponible: false`, « pas encore
disponible ») au lieu de rendre une liste vide trompeuse (`kairo/lecture.ts`).

## 1. Ajouts

| Capacité | Type | Lit | Notes |
|---|---|---|---|
| `entretiens` | outil, lecture | `interview` (+ nombre d'exercices) | filtres entreprise (égalité de clé), résultat, type, depuis ; vue `ui://kairo/entretiens` |
| `entretien` | outil, lecture | `interview`, `interview_exercise`, `interview_resource`, `interview_attempt`, `interview_answer` (compte seul) | consigne citée ligne à ligne (`> `), liens http seulement |
| `kairo://entretiens/{id}` | modèle de ressource | idem | liste ≤ 30, complétion |
| `preparation_entretien` | outil, lecture | catalogue public (copie versionnée) + `interview.prep_round_key`, `prep_plan`, `prep_plan_item` | tours « officiel » / « retours de candidats » écrits À PART, jamais fondus ; « passé le » = état privé |
| `kairo://preparation/{entreprise}` | modèle de ressource | idem | complétion sur les entreprises du catalogue |
| `activites_hors_candidatures` (ex-`leviers`) | outil, lecture | `levier` (185) + offre liée | défaut : pas commencés + en cours, prochaine échéance d'abord |
| `courrier` | outil, lecture | `mail_message` (155/176), `mail_gmail` (`connected_at`, `error`) | ce que Gmail a détecté, décision de Kairo, « à vérifier » et pourquoi, candidatures trouvées |
| `candidatures_sans_suite` | outil, lecture | `application`, `application_event` | règle de relance de l'app (`timeline.ts`, 10 jours) ; jamais « sans nouvelles » posé d'office |
| `contacts` | outil, lecture | `reseau.person`, `person_organization`, `organization`, `organization_alias` | nom, intitulé, organisations + type de lien enregistré (« à préciser » si vide) |
| `offres_apres_refus` (ex-`recandidater`) | outil, lecture | `company_open_offers` (152, repli sur `my_opportunity`), `company_alias_groups`, `company_reapply_list` | entreprises au statut « Refusé » → autres offres ouvertes 70+ ; délai noté par la personne, « trop tôt » dit, jamais bloquant |
| `recandidater_wishlist` | outil, **écriture** | `application_save` | lot ≤ 10, UNE confirmation (élicitation), seulement des offres d'une entreprise qui a refusé, paywall avant la question, id stable = celui d'`ajouter_wishlist` (aucun doublon entre les deux outils) |
| `entretiens_a_rattacher` | outil, lecture | `interview` sans candidature, `application` (hors mises de côté), `company_alias_groups` | candidatures de la même entreprise : même nom ou alias explicite (27/10, [`rattacher-entretien.md`](rattacher-entretien.md)) |
| `rattacher_entretien` | outil, **écriture** | `interview`, `application`, `application_event`, `echeance` | le bouton « Rattacher » de l'app, règle copiée de l'app (`npm run sync:link`) ; dossier jamais lu |
| `detacher_entretien` | outil, **écriture** | `interview` | le lien seul, comme l'app |
| `ajouter_entretien` | outil, **écriture** (29/10) | `interview`, + rattachement (`application`, `application_event`, `echeance`) | formulaire « Ajouter » + « Rattacher » de l'app ; candidature choisie PAR la personne ; doublon détecté ([`entretiens-ecriture.md`](entretiens-ecriture.md)) |
| `ajouter_exercices` | outil, **écriture** (29/10) | `interview_exercise` | à la suite, énoncé + exemples recopiés, titre déjà là non doublé |
| `ajouter_reponse` | outil, **écriture** (29/10) | `interview_answer` | code recopié tel quel, jamais renvoyé ; même code non doublé |
| `mettre_a_jour_entretien` | outil, **écriture** (29/10) | `interview` | résultat et champs courts (avant → après) ; notes et « ce que j'en retiens » ajoutés à la suite ; test en ligne rattaché passé : « à passer » clos + échéance de ce test faite (règle de l'app, 02/11) ; sinon ce que la candidature affiche est dit |
| `ajouter_capture` | outil, **écriture** (02/11) | `interview_file` + bucket `interview-files` | image vérifiée par ses octets, empreinte, légende ; stdio seulement (HTTP sans droit Storage) ; jamais relue |
| `importer_transcription` | outil, **écriture** (14/12) | `interview_exercise`, `interview_answer`, `interview_transcript`, `interview_moment`, `interview_reference_request` | export JSON d'une app d'écoute ; deux temps (texte numéroté → découpage donné en numéros) ; rien de réécrit, réponses suggérées pendant l'appel jamais importées ([`entretiens-ecriture.md`](entretiens-ecriture.md) § 8) |
| `ajouter_contact` | outil, **écriture** (02/11) | `reseau.person`, `organization`, `person_organization`, `interaction` | la Capture de l'app, le modèle du client à la place de son IA (citations vérifiées, « rien qui ne soit dans la note ») ; doublon → fiche existante complétée ([`reseau-ecriture.md`](reseau-ecriture.md)) |
| `modifier_contact` | outil, **écriture** (02/11) | `reseau.person` | le formulaire « Modifier » : champs changés seulement, jamais une valeur vide, coordonnées jamais montrées |
| `lier_contact` | outil, **écriture** (02/11) | `reseau.person_organization`, `organization`, `interaction` | lien prouvé par sa citation sinon « à préciser » ; nouveau poste : fins PROPOSÉES, une case chacune |
| `noter_echange` | outil, **écriture** (02/11) | `reseau.interaction`, `person.last_contact_at` | « Interactions » de la fiche ; dernier contact jamais en arrière ; rien d'à venir |
| `preparer_entretien` (prompt) | modifié | + les 3 derniers entretiens chez l'entreprise et sa fiche du catalogue, quand ils existent | consigne : tour officiel = confirmé (source), non officiel = toujours dit comme tel |

Le catalogue public de préparation vit dans l'app (`app/src/lib/prep/data/`, jamais en base) ; le
serveur MCP est livré seul. Copie versionnée : `src/kairo/generated/prep-catalogue.ts`
(`npm run sync:prep`), témoin `src/kairo/prep.test.mts` (échoue si la copie diffère de l'app).

## 2. Décisions prises sans Ben (à relire)

| Décision | Pourquoi | Réversible |
|---|---|---|
| Un entretien sort avec « ce que j'en retiens », ses exercices (consigne, règles, pièges, à retravailler) et ses liens ; **jamais** ses notes brutes, le code des réponses / essais, ni les captures | la migration 142 dit « aucun contenu lu par un modèle d'IA » : ici c'est l'assistant de la personne, à sa demande — on sort le strict utile à la préparation, le reste (interlocuteurs, coordonnées, code) reste dans l'app | oui (`kairo/entretiens.ts`) |
| Réseau : nom, intitulé, organisations, type de lien, date du dernier contact ; jamais e-mail, téléphone, LinkedIn, anniversaire, résumé, faits, interactions, carnet importé | lecture seule demandée ; les coordonnées d'un tiers n'ont rien à faire dans un prompt | oui (`kairo/reseau.ts`) |
| Courrier : objet et citation (contenus tiers) bornés, sans coordonnées ; jamais `message_key`, `before`, `link`, ni l'adresse Gmail | le corps n'est jamais stocké (155) ; le reste n'aide pas le modèle | oui |
| `offres_apres_refus` (lecture, ex-`recandidater`) et `recandidater_wishlist` (écriture) séparés | annotations honnêtes : une liste ne doit pas exiger l'accord d'écriture du client | — |
| `recandidater_wishlist` refuse une offre d'une entreprise qui n'a pas refusé (→ `ajouter_wishlist`) | outil ciblé, pas une seconde porte d'ajout générique | oui |
| Nom tapé court sans égalité de clé (« Squarepoint » pour « Squarepoint Capital ») : aucune ressemblance, mais la liste des noms exacts (`autres_refus`, `entreprises_notees`) | évals : sans elle, « aucune entreprise ne t'a refusé » était faux et trompeur | — |
| Renommés le 11/12 après le scan de l'annuaire d'OpenAI (08/12, noms jugés « peu clairs » ou « promotionnels ») : `leviers` → `activites_hors_candidatures`, `recandidater` → `offres_apres_refus`, `appliquer_crible` / `annuler_crible` → `appliquer_corrections_cv` / `annuler_corrections_cv` ; titres anglais | l'ancien nom reste accepté en `tools/call` (`aliases`, jamais listé) pour les clients qui ont gardé la liste en cache | oui (`aliases`) |
| Sans suite = `applied` / `followed_up` / `replied` dont le dernier signe (étape datée, contact, envoi) a ≥ 10 jours | même règle que la relance de l'app ; les e-mails ne comptent que par ce qu'ils ont appliqué | oui (`FOLLOW_UP_DAYS`) |

## 3. Vérifications

- `npm run verify` vert : typecheck, biome, **427 tests** (45 nouveaux : sentinelles de fuite sur chaque
  sortie — notes, code, captures, e-mail / téléphone d'un contact, adresse Gmail, corps d'e-mail —,
  base sans les migrations, MRTR de bout en bout pour l'écriture, rendu jsdom de la vue), build.
- `dist/` : le registre découvre 19 outils, 5 modèles de ressource, 5 vues (stdio de Ben inchangé :
  `node --env-file=mcp/.env mcp/dist/server.js`).
- Évals : 58 demandes (41 + 17), Sonnet 5.5 **58/58**, Haiku 5.5 **58/58** — `evals/RAPPORT.md` § 6.

## 4. Pour Ben / Cowork

- Rien à appliquer, rien à déployer. Si 142, 143, 176 ou 185 ne sont pas en prod, les outils
  concernés le disent ; ils s'allument seuls après la migration.
- Après une modification du catalogue de préparation dans l'app : `cd mcp && npm run sync:prep`
  (sinon le test du catalogue échoue).
- À essayer dans Claude Code : « qu'est-ce que gmail a détecté cette semaine », « quelles candidatures
  n'ont pas de suite », « comment se passe le recrutement chez Millennium », « <entreprise> m'a refusé,
  ils ont d'autres offres ? ».
