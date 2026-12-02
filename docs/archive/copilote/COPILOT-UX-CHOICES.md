# Copilote — les 8 choix UX du panneau latéral : décidés par Ben le 07/10/2026

Les huit choix soumis au labo le 06/10 sont **tranchés**. Ils sont consignés dans
`docs/COPILOT-SPEC.md` (§ 9, et leurs conséquences aux § 6, 10, 14, 15, 16). Ce fichier garde
la trace : ce qui était proposé, ce que Ben a choisi, ce que ça entraîne.

| # | Choix | **Décidé par Ben le 07/10** | Défaut que la spec proposait | Écart |
|---|---|---|---|---|
| 1 | Ordre des champs | **C** — par état (« à toi », « à vérifier », sûrs repliés), avec une bascule « ordre de la page » | B (par état, sans bascule) | bascule en plus |
| 2 | Forme de la confiance | **C** — rien sur les champs sûrs ; un signal seulement sur « à vérifier » et « à toi » | C | aucun |
| 3 | Champ incertain | **A** — écrit dans la page et surligné | B (proposé dans le panneau, page vide jusqu'au clic) | **inverse** |
| 4 | Où se lit la source | **B** — au dépliage du champ, pour tous les champs | A pour « à vérifier », B pour les sûrs | la source des « à vérifier » n'est plus visible d'emblée |
| 5 | Marques dans la page | **A** — sur chaque champ rempli ; cliquer un champ fait défiler le panneau jusqu'à lui | C (marques sur « à vérifier » et « à toi » seulement) | plus de marques, lien page → panneau |
| 6 | Où tu corriges | **C** — dans le panneau et dans la page, synchronisés | C, sous réserve du banc | la réserve tombe : c'est une exigence |
| 7 | Apprendre d'une correction | **B** — une question à chaque correction (« retenir pour la suite ? ») | C (toujours, sauf case « seulement cette fois ») | **inverse** : rien n'est retenu sans réponse |
| 8 | Après l'envoi, dans un lot | **B** — la confirmation reste, bouton « Suivante » | B | aucun |

Les options écartées, pour mémoire : 1 A (ordre du formulaire), 1 B ; 2 A (trois états nommés),
2 B (pourcentage) ; 3 B, 3 C (écrit si requis) ; 4 A (toujours visible), 4 C (icône) ; 5 B
(aucune marque), 5 C ; 6 A (panneau seul), 6 B (page seule) ; 7 A (toujours, en silence), 7 C ;
8 A (l'onglet se ferme seul), 8 C (3 secondes puis suivant).

## Ce que ces choix entraînent (demandé par Ben le 07/10)

### 3 A + 5 A — un champ incertain part écrit dans la page : il ne doit pas pouvoir passer inaperçu

- **La marque « à vérifier » est la plus forte de la page** : liseré épais en deux tons (clair
  et foncé, pour rester visible sur n'importe quel fond) **et** une étiquette `À VÉRIFIER`
  accrochée au champ. Jamais la couleur seule. Elle reste tant que le champ n'est pas relu.
- **« Relu » est un geste, pas un regard** : « ok » sur le champ dans le panneau, ou une
  correction (dans le panneau ou dans la page). Cliquer le champ dans la page fait défiler le
  panneau jusqu'à lui ; ça ne le marque pas relu.
- **Garde-fou avant l'envoi** : un compteur dans le panneau, au-dessus de la consigne
  d'envoi — « 2 champs à vérifier, pas encore relus » — cliquable (il mène au premier). Il est
  **informatif** : le copilote ne touche pas au bouton de la page, ne le grise pas, ne
  l'intercepte pas.
- **Si la candidature part quand même** avec des champs non relus : la fiche le dit
  (« Envoyée. 2 champs à vérifier sont partis sans relecture : … »), rien n'est retenu en
  mémoire pour ces champs, et la mesure le compte (`sent_unreviewed`).
- Le panneau reste la référence : une page peut masquer ou imiter une marque, elle ne peut pas
  toucher au panneau.

### 7 B — une question à chaque correction, et une sortie

- La question : « Retenir cette réponse pour la suite ? » — **Retenir** / **Cette fois
  seulement**, avec une case **« Ne plus demander pour ce type de champ »**.
- La case fixe la règle pour le **type de champ** d'après la réponse donnée : *retenir sans
  demander*, ou *ne jamais retenir*. Six types : liste liée au profil (école, majeure, pays…),
  question fermée, réponse courte, réponse rédigée, droit au travail, question démographique.
  Réversible dans Réglages › Copilote.
- **Confirmé par Ben le 07/10 (spec, Q17)** : « à chaque correction » est étendu aux deux
  autres façons de faire entrer quelque chose en mémoire — remplir un champ « à toi », et
  valider par « ok » une proposition incertaine. Règle unique : *rien n'entre en mémoire sans
  ta réponse, sauf pour un type où tu as dit de ne plus demander*. Si tu voulais la question
  sur les seules corrections, les deux autres cas reviennent à « retenir en silence, annulable ».

### 5 A — ce que coûtent les marques

≈ 6 jours de travail répartis sur les semaines 1 à 3 : un calque commun (2,5 j), l'ancre de
chaque pilote (1 j), la vérification par adaptateur (2,5 j). Avec le garde-fou et la question
d'apprentissage (≈ 1,5 j), le plan passe de 20 à ≈ 27,5 jours — Ben a décidé le 07/10 de tout
garder (Q16). Détail : spec § 15.0.

### 6 C — la synchronisation devient une exigence

Ce que Ben tape dans la page arrive dans le panneau et dans le dossier ; ce qu'il corrige dans
le panneau est écrit dans la page et relu. Les frappes de Ben se reconnaissent à ce qu'elles
sont « de confiance » (`isTrusted`), celles du copilote ne le sont pas — un argument de plus
pour les événements synthétiques (spec § 5.1).

## Depuis, le même jour : les réponses de Ben au § 0 de la spec

- **Workday** : s'arrêter à chaque étape (Q10, décidé le 07/10).
- **Remplir en arrière-plan** quand la sonde dit que c'est possible, sinon à l'affichage (Q11,
  décidé le 07/10).
- **Qui clique sur Envoyer** : un réglage — « je clique » par défaut, « envoi auto » si Ben
  l'allume après un avertissement (Q1, changée le 07/10). Ce n'était pas un choix du labo ; son
  avertissement, son compte à rebours et ses libellés sont au § 9.6 de la spec. Le garde-fou
  « pas encore relus » ci-dessus ne concerne que le mode « je clique » : en envoi auto, un seul
  champ à vérifier suffit à empêcher le clic.

## Restent ouvertes

- Hors lot, sur un formulaire reconnu : signaler « je peux remplir cette page » par un badge sur
  l'icône seulement, ou aussi par une pastille dans la page ? (Chrome interdit d'ouvrir le
  panneau sans un geste : il ne s'ouvrira jamais tout seul.)
- Les champs « à toi » sont vides : le choix 5 A (« chaque champ rempli ») ne les marque pas
  dans la page. Les marquer aussi ?
