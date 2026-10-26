# « Mon CV » adapté à une offre — textes de l'interface (skill ux-copy, 21/10/2026)

Même voix que « Mon CV » (`docs/cvprep/COPY.md`) : tutoiement, phrases courtes, un mot par objet
(glossaire `CONTEXT.md` › « Mon CV : adapter le CV à une offre »). Boutons = un verbe et son objet.
Erreurs = ce qui s'est passé, et le geste qui débloque. « L'IA » à l'écran, jamais « le modèle ».
Capitales réservées aux badges (BLOQUANT, IMPORTANT, MINEUR, À CONFIRMER).

## Entrées

- Fiche d'une offre : **« Adapter mon CV à cette offre »** (« CV adapté à cette offre » quand le
  PDF existe) ; file « À envoyer » : **« Adapter mon CV »** (la ligne dit déjà de quelle offre il
  s'agit ; le nom accessible complète avec l'offre).
  Alternatives écartées : « Optimiser mon CV » (promet un résultat), « Passer le jury » (jargon
  interne), « CV sur mesure » (vague sur ce qui est fait).
- Déjà un PDF adapté pour cette offre : **« CV adapté »** (mène à la même page).

## Page

- Titre : **Adapter mon CV à cette offre** — sous-titre : « {poste}, {entreprise} ».
- Ligne d'explication, une fois : « Trois juges lisent ton CV de base contre cette offre et
  cherchent une raison de te rejeter. Tu décides de chaque correction : rien n'est changé sans
  toi. »
- Les trois Juges (court / rôle) :
  - **Filtre ATS** — « Les mots-clés de l'offre, les intitulés, les dates. »
  - **Recruteur, 10 secondes** — « Ce qu'il voit d'abord, ce qui le fait passer au suivant. »
  - **Manager technique** — « Ce qu'il creusera en entretien. »

## Avant le jury

| Cas | Texte | Action |
|---|---|---|
| Pas encore de jury | Kairo part de ton CV de base (les lignes de Mon CV), jamais d'une version déjà adaptée. | « Lancer le jury » |
| CV de base vide | Ton CV n'est pas encore découpé. Enregistre-le dans Mon CV, puis reviens ici. | « Ouvrir Mon CV » |
| Fonction pas ouverte (179 absente) | L'adaptation du CV arrive bientôt sur ton compte. | — |
| Démonstration | Démonstration : un CV fictif, rien n'est enregistré. | — |

## État du jury

| État | Texte |
|---|---|
| En file | Le jury lit ton CV. Compte une à deux minutes ; tu peux quitter la page, tout est gardé. |
| Quota | Quota du mois atteint : pas de nouveau jury avant le {date}. Tu peux corriger ton CV à la main et composer le PDF. |
| Plafond | Le jury est en pause pour tout Kairo. Corrige ton CV à la main en attendant, le PDF se compose quand même. |
| Coupé | Le jury n'est pas ouvert sur ton compte pour l'instant. Corrige ton CV à la main, le PDF se compose quand même. |
| Erreur | Le jury n'a pas pu lire ton CV. Relance-le ; si ça recommence, corrige à la main. |
| Fini, rien | Aucun des trois ne trouve de raison de te rejeter sur cette offre. |
| CV de base changé | Ton CV de base a changé depuis ce jury. Relance-le pour repartir de la version actuelle : tes décisions sur ce jury seront effacées. |

Bouton secondaire : **« Relancer le jury »** — confirmation en ligne : « Relancer efface les
corrections et décisions de ce jury, et repart de ton CV de base actuel. » → « Relancer » ·
« Annuler ».

## Relecture

- Groupes : **Ta demande** · **BLOQUANT** (« Te ferait rejeter ») · **IMPORTANT** · **MINEUR** ·
  **Sans correction possible** (« Le jury a raison, mais rien dans tes sources ne permet de
  corriger sans inventer. »).
- Une Objection : badge de Gravité, Juges (« Filtre ATS · Manager technique »), la ligne citée
  (« Ta ligne : « … » »), la raison, puis la Correction :
  - **Reformuler** / **Préciser** : le nouveau texte ;
  - **Déplacer** : « Avant « … » » / « Après « … » » (ou « Toute la rubrique {nom} avant {nom} ») ;
  - **Retirer** : « Retirer cette ligne » (« et ses puces » pour une entrée).
- Gestes : **« Garder »** · **« Modifier »** · **« Écarter »**. Gardée : « Gardée » + « Annuler ».
  Écartée parce qu'une autre est gardée : « Remplacée par une autre correction de cette ligne. »
- À confirmer : badge À CONFIRMER + « Mots absents de tes sources : Kubernetes. » — le bouton
  dit **« Je confirme »** (« Tu affirmes que c'est vrai : la correction devient la tienne. »).
- Sans correction possible, la raison de l'écart :
  - nombre : « La correction ajoutait « 30 % », qu'aucune source ne donne. »
  - compétence : « La correction ajoutait « Java » à tes compétences, sans preuve dans ton CV. »
  - lien : « La correction ajoutait un lien qui n'est pas dans ton CV. »
  - note : « La correction touchait à une note scolaire : Kairo ne la réécrit jamais. »
  - déplacement : « Le déplacement proposé sortait la ligne de sa rubrique. »
  - suite : « Si c'est vrai, écris-le dans la fiche de la ligne (Mon CV), ou modifie la ligne toi-même. »

## Ce que je veux en plus

- Libellé : **Ce que je veux en plus** — aide : « Dis-le avec tes mots : « remonte ReCHor »,
  « mets Jan 2028 ». L'IA en tire des corrections que tu décides ensuite. Ce que tu écris vaut
  source. »
- Bouton : **« Traduire en corrections »** (alternatives écartées : « Appliquer » — rien n'est
  appliqué sans décision ; « Envoyer » — ne dit pas ce qui se passe).
- Compteur : « Encore {n} demande(s) avant de relancer le jury. » / à 0 : « Deux demandes par
  passe : relance le jury pour en faire une autre. »
- En file : « L'IA lit ta demande… ». Fini : les corrections apparaissent sous « Ta demande ».

## Correction à la main

Sur une ligne de l'aperçu : **« Modifier la ligne »** · **« Retirer »** · **« Monter »** ·
**« Descendre »**. Une correction à la main s'applique tout de suite (c'est la tienne) ; « Annuler »
la retire.

## Aperçu et PDF

- Titre **Version adaptée** — « {n} corrections appliquées. Ce que tu vois est ce que le PDF
  montrera. » Lignes changées marquées « reformulée », « précisée », « déplacée ».
- **En-tête du PDF** : « Ton nom et tes coordonnées ne partent jamais à l'IA : ils ne servent qu'au
  PDF. » — « Reprendre l'en-tête de mon CV ».
- Bouton principal : **« Composer le PDF »** — puis **« Télécharger le PDF »** et la ligne
  « Le copilote joindra ce PDF à ta candidature à cette offre, à la place de ton CV. »
- PDF plus à jour : « Le PDF ne suit plus tes dernières décisions. » → « Recomposer le PDF ».
- Trop long : « Le CV adapté dépasse une page d'environ {n} lignes. Retire une ligne ou deux (les
  moins utiles pour cette offre), puis recompose. »
- Retirer : **« Supprimer cette adaptation »** — « Le copilote reprendra ton CV de base pour cette
  offre. » → « Supprimer » · « Annuler ».

## Messages courts

« Jury lancé. » · « Demande envoyée à l'IA. » · « PDF composé : une page. » · « Enregistré. »
· « Adaptation supprimée. »
