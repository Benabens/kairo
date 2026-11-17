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
| `ajouter_veille(resume, competences, auteur?, lien?, date_post?)` | écriture confirmée | Une fiche de Leviers › Veille compétences. Compétences CITÉES par le post seulement ; adresse sans suivi, jamais deux fois. |
| `veille_competences(competence?, limite?)` | lecture | Les fiches et les compétences les plus citées (même clé que le vocabulaire des questions). |
| `noter_preparation(entreprise, tour, resume, source_url?, …)` | écriture confirmée | Un ajout PRIVÉ de préparation (entreprise × tour), mis à jour s'il existe. **Officiel seulement** si la source est sur un domaine officiel déjà connu de la fiche (`officialHosts`), sinon « retours de candidats », raison dite. Le catalogue public n'est jamais modifié. |

`preparation_entretien` rend en plus `mes_ajouts` (à part du catalogue) ; `ajouter_exercices`
prend un `espace` facultatif, seulement si la personne le dit (sinon la règle de la base).

Ce qui ne sort jamais : le code de départ et les tests d'un exercice, les notes brutes, les
coordonnées (`personText`). Une question vue en vrai sort avec sa source (page, date de lecture,
citation ≤ 25 mots) et le lien de la plateforme ; son énoncé complet n'est pas recopié.

Tests : `src/capabilities/tools/entrainement.test.mts`, `veille-preparation.test.mts`,
`confirmation-e2e.test.mts` (liste fermée des outils solo), base `src/testing/training-db.ts`.
