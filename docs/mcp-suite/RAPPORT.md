# MCP — `meilleures_offres` et `suivi` (07/11/2026)

## Résultat

- `meilleures_offres` s'appuie sur `inbox_queue` (199), qui exclut déjà toute offre portant une candidature du compte, y compris `ignored`. Le repli sans la 199 applique désormais la même exclusion ; `inclure_ignorees: true` permet explicitement l'ancienne lecture.
- `inbox` garde exactement la règle de la RPC et de l'Inbox : offre suivie exclue, autres offres de la firme conservées et marquées par `inbox_standing`. Aucun rapprochement flou n'a été ajouté.
- `suivi` rend 25 lignes par défaut (50 maximum), un curseur stable `(updated_at, id)`, et omet les notes. `inclure_notes: true` les restitue.

## Mesures en lecture seule — compte de test, 07/11

- Les 12 premières lignes de `inbox_queue` ne contiennent actuellement aucune candidature `ignored` : **12 avant, 12 après**. L'écart signalé (7/12) venait donc du chemin historique de `meilleures_offres`, pas de la RPC 199 actuelle.
- Une page allégée de `suivi` de 25 lignes pèse **5 042 caractères** sur les champs de suivi avant ajout des offres, très sous la cible de 20 000 caractères ; les notes complètes ne sont plus présentes par défaut.

## Migration

Aucune. La migration 199 en production porte déjà la règle commune SQL de l'Inbox et la référence TypeScript reste inchangée. La 202 demeure réservée à la PR #133.
