# Le PDF adapté est composé par l'app, sans modèle ni file

Le CV adapté à une offre devient un PDF d'une page, à la même mise en forme pour tous (celle du
`cv.py` de Ben : Times, rubriques soulignées, dates à droite, puces). On aurait pu le faire
composer par le worker Python avec reportlab, comme `cv.py`. On le compose dans l'app (action
serveur, `pdf-lib`, `app/src/lib/cv/pdf.ts`), à partir de la Version adaptée telle que la base la
tient, puis on le range dans le stockage privé `cv-adapted` sous la session du compte. Décidé le
21/10/2026 (chantier « Mon CV » adapté, migration 179).

Pourquoi : composer un PDF n'appelle aucun modèle ; le faire passer par la file le rendrait
dépendant du worker (le Mac du propriétaire endormi, Railway en panne) et du quota — alors que la
règle du 12/10 veut qu'hors quota l'édition à la main ET le PDF restent possibles. L'action
serveur répond tout de suite, la mise en page est la même partout (une seule implémentation,
testée en relisant le PDF avec pdf.js), et le service_role n'entre jamais dans Vercel : le dépôt
se fait sous la RLS du compte.

## Conséquences

- La mise en page de `cv.py` est recopiée en TypeScript (tailles, marges, filets) : un changement
  du gabarit de Ben ne passe pas tout seul dans Kairo — c'est voulu (même rendu pour tous).
- Les polices standard du PDF (Times) n'écrivent que le jeu WinAnsi : un caractère hors de ce jeu
  est remplacé (« → » devient « -> », une lettre accentuée rare perd son accent, sinon « ? »).
- Une page au plus : les tailles se resserrent jusqu'à 88 % ; au-delà, l'écran dit de combien de
  lignes le CV dépasse et c'est la personne qui choisit quoi retirer.
