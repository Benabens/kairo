# MCP — « Mon CV » depuis Claude (02/11/2026, chantier cv-v3)

Brief de Ben : depuis Claude, envoyer tout ce qui touche un projet à la bonne ligne du CV, et piloter tout le
jury (sans offre ou contre une offre). Dix outils, découverts par le registre comme les autres. Règles de l'app
copiées telles quelles par `npm run sync:cv` dans `src/kairo/generated/cv-rules.ts` (fiche, jury, PDF ; témoin
d'empreinte `src/kairo/cv.test.mts`, et `ci-mcp` se lance quand un de ces fichiers de l'app change). Migration
requise : **198** (sans elle, les outils disent « pas encore ouvert sur ton compte »).

## Les outils et leurs paramètres

| Outil | Paramètres | Ce qu'il fait | Confirmation |
|---|---|---|---|
| `mon_cv` | — | Les lignes du CV dans l'ordre, numérotées (type, rubrique, puce de quelle entrée), et l'état de leur fiche (éléments, à confirmer, messages). | lecture |
| `fiche_ligne` | `ligne_id` ou `numero` | La fiche par rubrique (contexte, ce que j'ai fait, résultats, stack, liens, questions probables et réponses, pièges), chaque élément avec ses sources et ce qui est « à confirmer » (avec la raison), puis les 12 derniers messages de la discussion. | lecture |
| `ajouter_a_la_ligne` | `ligne_id` ou `numero`, `nature` (texte · notes · depot · document · conversation), `titre`?, `contenu` (≤ 20 000) | Le matériau entre dans la discussion de la ligne comme source « ajouté depuis Claude » ; Kairo met la fiche à jour (un tour de discussion, en file). | élicitation |
| `lancer_jury` | `offre_id`? ou `recherche`? (aucun : le jury sans offre, contre les cibles) | Lance le jury (une passe = une fiche du quota). Recherche : candidatures suivies d'abord, puis le catalogue ; plusieurs offres → la liste, rien de lancé. | élicitation |
| `resultat_jury` | `offre_id`? | Statut (pas lancé, en file, prêt, quota, en pause, fermé, échec) ; verdict d'une phrase par juge ; sous chaque juge, TOUTES ses objections (ligne citée mot pour mot, SA gravité 🔴 / 🟠 / 🟡, SON pourquoi, UNE correction, état, conflits, « aussi » : les autres juges qui la font) ; ta demande ; ordre de bataille (portée : toutes tes candidatures / cette offre / tes cibles) ; progression. | lecture |
| `decider_jury` | `offre_id`?, `decisions` : [{ `objection`, `choix` (garder · ecarter · modifier · annuler), `texte`?, `je_confirme`? }] | Les décisions de la personne, avec les règles de l'app (un conflit se tranche, « Je confirme » exigé pour un mot sans source). UPDATE étroit gardé par `updated_at` : une décision prise dans l'app entre-temps n'est jamais écrasée. Rend un jeton pour `annuler` (décisions d'avant remises). | élicitation (depuis le 05/11, `mcp-confirme`) |
| `demande_jury` | `offre_id`?, `demande` (≤ 2 000) | « Ce que je veux en plus », traduit par l'IA en corrections sous « Ta demande » (deux par passe). | élicitation |
| `pdf_cv_adapte` | `offre_id` | Compose le PDF d'une page (code de l'app, pdf-lib), le range dans `cv-adapted/<compte>/<adaptation>.pdf` avec cette candidature (à joindre au formulaire à la place du CV), rend un lien signé de 5 minutes. Par le connecteur web : renvoie vers la page de l'app (le jeton `kairo_mcp` n'a aucun droit sur le stockage, décision S3). | élicitation |
| `appliquer_corrections_cv` (ex-`appliquer_crible`) | — | Applique au CV de base les corrections gardées du jury sans offre (RPC `cv_base_apply`, Révision gardée ; lignes changées comptées comme l'écran, `changedLines`). Refusé si le CV a changé depuis le jury (texte ou ordre) ou s'il est déjà appliqué. | élicitation (depuis le 05/11) |
| `annuler_corrections_cv` (ex-`annuler_crible`) | — | Revient à l'avant (RPC `cv_base_revert`) sans écraser une ligne changée depuis. | élicitation (depuis le 05/11) |

Les descriptions disent au modèle que le résultat du jury est à montrer tel quel et que rien ne s'applique sans
la décision de la personne ; `decider_jury` ne s'appelle qu'avec ses choix.

« élicitation » = la confirmation commune des écritures (`docs/confirmation.md`) : un client sans élicitation (Cowork)
reçoit un aperçu, puis rappelle avec `confirme: true` après l'accord de la personne. L'ancien `confirmer: true` des deux
outils du crible (pensé pour Cowork avant cette règle) est retiré : un seul moyen de confirmer, toujours avec l'aperçu.

## Règles tenues

- **Le compte de la session, jamais service_role** : RLS et paywall de la 198 ; `assertWriteAccess` avant toute
  question ; aucune écriture avant le dernier `elicit` (ARCHITECTURE § 8).
- **Mêmes cadences que le reste du MCP** (seau par outil) et celles de la base : `cv_material` 60 / h, `cv_jury`
  20 / h, `cv_pdf` 30 / h.
- **Jamais au journal** : ni ligne du CV, ni message, ni matériau ; seulement l'action et des compteurs.
- **L'en-tête du PDF** (nom, coordonnées) n'est lu que pour composer le PDF ; il ne sort d'aucun outil (témoin).
- **Notes scolaires et coordonnées masquées** dans tout ce que rendent les outils (`src/kairo/cv-mask.ts`, mêmes
  motifs que le Jury, témoin partagé `scraper/tests/fixtures/cvjury/masks.json`) ; `decider_jury` refuse un texte
  qui recopie une marque.
- **Honnêteté** : la fiche montrée est celle de l'écran (`ficheView` : citations revérifiées, nombres sans source
  « à confirmer ») ; les corrections du jury gardent leurs bacs (« à confirmer », « sans correction possible »).

## Essai réel (03/11, local)

Vrai code des outils sous un jeton du compte propriétaire, sur la base de répétition et PostgREST locaux (RLS
réelle), avec le vrai worker et la vraie CLI : `resultat_jury` sur le CV de Ben contre ses cibles et contre une
offre Barclays du catalogue, `ajouter_a_la_ligne` (notes NanoSynex), `fiche_ligne`. Rendus :
`docs/cv-v3/essai/`.

## Tests

`src/capabilities/tools/mon-cv.test.mts` (14 : objection commune sous chacun de ses juges, notes et coordonnées masquées et marque refusée, ordre et numéros, fiche et « à confirmer », ajout confirmé / refusé /
sans abonnement, rendu du jury par juge et ordre de bataille, jury en file, lancer sans offre / offre / recherche,
décisions et conflit, « Je confirme » exigé, demande libre, PDF rangé et lien court, connecteur web renvoyé vers
l'app, appliquer puis annuler, CV changé depuis) ; `src/kairo/cv.test.mts` (copie à jour, chemins de `ci-mcp`, même
fiche et même plan du Crible que l'app) ; `src/kairo/cv-mask.test.mts` (témoin des masques partagé avec le worker).
