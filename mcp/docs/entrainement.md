# Entraînement, veille, préparation (Entretiens v2, 16/11/2026)

Migration **221** (`training_review`, `skill_post`, `prep_entry`, colonne `interview_exercise.space`).
Moteur copié de l'app par `npm run sync:training` (`app/src/lib/training/`, `questions/tags.ts`,
`leviers/veille.ts` → `src/kairo/generated/training.ts`, témoin `src/kairo/entrainement.test.mts`).
Glossaire : `CONTEXT.md` § Entraînement.

| Outil | Sorte | Ce qu'il fait |
|---|---|---|
| `prochaine_question(espace?, entreprise?, deja_servies?)` | lecture | La question suivante : à revoir (la plus en retard), puis celles de la personne jamais travaillées (la plus récente), puis les **vues en vrai** (catalogue sourcé, firmes visées d'abord : entretien à venir ou candidature en cours). Rend les projets de Mon CV et la préparation de la firme pour juger, et la consigne de séance. |
| `noter_reponse(cle, note 1-4, retour, reponse?)` | écriture **solo** | Un passage (FSRS-6, rétention 0,9, jour de Lausanne) : jour de retour, jeton d'annulation. Rejouée le même jour avec la même note et le même retour : rien en double. |
| `ou_j_en_suis(espace?)` | lecture | Par espace et par compétence : à revoir, nouvelles, maîtrisées, faibles, historique ; lien de la page. |
| `ajouter_veille(resume, competences, auteur?, lien?, date_post?, role?, priorites?, projets?, sources?, notes?, image_url? \| image_base64?)` | écriture **solo** (17/11) | Une fiche de Leviers › Veille compétences ; avec `role`, une **cible** (« ce que je viserais pour devenir … ») : priorités indispensable / utile / bonus, projets cochables, sources https, notes, capture. Compétences CITÉES seulement ; adresse sans suivi, jamais deux fois. |
| `modifier_veille(id, …mêmes champs, cocher?, retirer_capture?)` | écriture **solo** | Seuls les champs donnés changent ; une liste donnée remplace ; `cocher` coche un projet par son titre. |
| `retirer_veille(id)` | écriture **solo** | La fiche part ; `annuler` la remet à l'identique (7 jours). |
| `veille_competences(competence?, cibles?, limite?)` | lecture | Les fiches (cibles comprises) et les compétences les plus citées, avec combien les disent indispensables (même clé que le vocabulaire des questions). |
| `competences_demandees(fiche?, role?, competence?, limite?)` | lecture | Pour un rôle visé : ce que demandent les offres ouvertes de Kairo dont le titre contient les mots du rôle (compétence · nombre d'offres · acquise ou non · priorité de la fiche), la prochaine compétence avec son pourquoi chiffré, et les offres (id pour `offre`). Migration 242 ; sans elle, « pas encore disponible ». |
| `noter_preparation(entreprise, tour, resume, source_url?, …)` | écriture confirmée | Un ajout PRIVÉ de préparation (entreprise × tour), mis à jour s'il existe. **Officiel seulement** si la source est sur un domaine officiel déjà connu de la fiche (`officialHosts`), sinon « retours de candidats », raison dite. Le catalogue public n'est jamais modifié. |

`ajouter_veille` et `modifier_veille` sont en `openWorldHint: true` depuis le 11/12 (scan de l'annuaire d'OpenAI) : `image_url` fait télécharger l'image par le serveur sur un site tiers, en lecture seule ; rien n'est publié.

`preparation_entretien` rend en plus `mes_ajouts` (à part du catalogue) ; `ajouter_exercices`
prend un `espace` facultatif, seulement si la personne le dit (sinon la règle de la base).

Ce qui ne sort jamais : le code de départ et les tests d'un exercice, les notes brutes, les
coordonnées (`personText`). Une question vue en vrai sort avec sa source (page, date de lecture,
citation ≤ 25 mots) et le lien de la plateforme ; son énoncé complet n'est pas recopié.

Tests : `src/capabilities/tools/entrainement.test.mts`, `veille-preparation.test.mts`,
`confirmation-e2e.test.mts` (liste fermée des outils solo), base `src/testing/training-db.ts`.

## Captures de la veille (222, 17/11)

Le MCP en ligne n'a aucun droit sur Storage (`kairo_mcp`, `docs/s3.md`). La capture d'une fiche
passe donc par la base : l'outil inscrit sur la fiche le chemin imposé (`<compte>/<fiche>.<ext>`)
et l'empreinte SHA-256 des octets (`image_sha256`), et dépose les octets dans
`skill_post_image_inbox` (4 Mo, 20 en attente par compte). L'app les range dans le bucket privé
`skill-post-images` à la lecture de Leviers › Veille, sous la session du compte, seulement si
l'empreinte est celle que la fiche attend (une capture annulée ou remplacée n'est jamais rangée).
Image par adresse (`src/kairo/veille-capture.ts`) : https, hôte public vérifié AU MOMENT de la
connexion (pas de rebinding), redirections suivies à la main (3) et revérifiées, 10 s, 4 Mo lus au
plus, type lu aux octets. Une adresse refusée par son site : la fiche s'écrit sans capture et le
dit.
