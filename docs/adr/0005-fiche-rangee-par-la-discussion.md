# 0005 — La Fiche d'une Ligne est rangée par la Discussion, sans « Garder » par élément ; le Crible réutilise l'Adaptation

Date : 02/11/2026 · Chantier cv-v3 (brief de Ben relayé par Cowork, et son complément) · Migration 198.

## Contexte

Depuis le 20/10 (cvprep, migration 165), la Fiche d'une Ligne se remplissait par des formulaires (Raconter :
ce que tu sais, situation / objectif / ce que j'ai fait / résultat ; Questions ; Pièges) et par des
**Propositions** du modèle qu'il fallait garder, modifier ou écarter une à une. Ben : « ça prend du temps,
l'utilisateur ne remplira jamais, on remplace ça ». Il veut une **Discussion** : la personne parle de sa ligne
(clavier ou voix), Kairo pose les questions d'un recruteur et range ce qu'elle dit dans une Fiche complète.

Il veut aussi le Jury sans offre (« contre mes cibles ») avec la même relecture que celui d'une offre, et
dont les Corrections gardées s'appliquent au CV de base, avec une trace et un retour arrière.

## Décision

1. **La Fiche n'a plus de Proposition à garder.** Ce que Kairo range (`cv_line_chat.fiche`, écrit par le worker
   seul) vient de ce que la personne a dit ou envoyé : chaque fait cite sa Source, vérifiée par le code au
   moment d'écrire (worker) ET à chaque affichage (écran, MCP). La personne ne « garde » rien : elle **modifie**
   un élément (il devient le sien, dans `cv_line.sheet.items`, et ne sera plus jamais réécrit par Kairo) ou le
   **retire** (sa clé passe dans `seen` : il ne revient plus). Deux colonnes, deux écrivains, aucune course :
   le worker ne touche jamais `sheet`, la personne ne touche jamais `fiche`.
2. **L'ancienne Fiche n'est pas migrée en base : elle est relue.** Notes, histoire, chiffres, liens, questions,
   pièges et « à ne pas affirmer » restent où ils sont (`cv_line.sheet`, 165) et s'affichent dans les rubriques
   de la nouvelle Fiche ; les notes restent une Source de la Discussion. Aucune donnée déplacée : le retour
   arrière de la 198 ne perd rien de ce que la personne a écrit.
3. **Le Crible est une Adaptation sans offre** (`cv_adaptation.scope = 'base'`, une par compte), lue par le
   même worker, relue par la même page (`AdaptPage` avec une cible) et les mêmes règles (`lib/cv/adapt.ts`).
   L'appliquer au CV de base passe par une RPC qui recalcule la version d'après ce que la base tient et garde
   une **Révision** (lignes avant / après) ; le retour arrière ne réécrit jamais une ligne que la personne a
   changée depuis.

## Alternatives écartées

- **Garder chaque élément rangé** (comme les Propositions) : c'est exactement la friction que Ben voulait
  supprimer, et ce que Kairo range est déjà la parole de la personne, citée.
- **Le modèle réécrit `sheet` directement** : il remplacerait ce que la personne a écrit, et deux écritures
  concurrentes (écran, worker) perdraient des données.
- **Copier l'ancienne Fiche dans des messages ou des éléments par SQL** : irréversible sans perte, pour un gain
  nul (la relecture coûte quelques lignes de code pur, testées).
- **Une table à part pour le Crible** : la relecture (verdicts, conflits, bacs, ⌘Z, demande en plus) et le worker
  auraient été dupliqués ; le brief demande de réutiliser, pas de dupliquer.

## Conséquences

- Une reformulation qui change le sens avec des mots cités (« ses mails » → « mes mails ») passe le contrôle des
  citations : la consigne le dit au modèle (essai réel du 03/11), l'écran montre la source de chaque élément et la
  personne corrige d'un clic ; le contrôle reste littéral (même limite que le Jury).
- Le modèle range la Fiche entière à chaque tour, mais rien ne s'y perd : un élément qu'il ne redit pas est repris
  tant que ses sources tiennent, il ne part que s'il le retire (`retire`, un message plus récent le contredit) ; ce
  que la personne a retiré est gardé à part et ne revient jamais, même reformulé (relecture du 03/11).
- `opportunity_id` de `cv_adaptation` accepte NULL pour le seul Crible (contrainte `cv_adaptation_scope_offer`) ;
  tout code qui lit une Adaptation par son offre l'ignore naturellement.
