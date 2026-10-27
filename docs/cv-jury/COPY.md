# « Mon CV » adapté à une offre — textes de l'interface (skill ux-copy, 21/10, refonte du 26/10/2026)

Même voix que « Mon CV » (`docs/cvprep/COPY.md`) : tutoiement, phrases courtes, un mot par objet
(glossaire `CONTEXT.md` › « Mon CV : adapter le CV à une offre » : Verdict, Conflit, Objection…).
Boutons = un verbe et son objet. Erreurs = ce qui s'est passé, et le geste qui débloque. « L'IA » à
l'écran, jamais « le modèle ». Capitales réservées aux badges (BLOQUANT, IMPORTANT, MINEUR,
CONFLIT, À CONFIRMER) — et aux rubriques DU CV dans l'aperçu, parce que le PDF les écrit ainsi.
**Jamais de score ni de pourcentage** : l'erreur n° 1 des concurrents (`AUDIT-CONCURRENTS.md`).

## Entrées

- Fiche d'une offre : **« Adapter mon CV à cette offre »** (« CV adapté à cette offre » quand le
  PDF existe) ; file « À envoyer » : **« Adapter mon CV »** / « CV adapté » (la ligne dit déjà de
  quelle offre il s'agit ; le nom accessible complète avec l'offre).
  Alternatives écartées : « Optimiser mon CV » (promet un résultat), « Passer le jury » (jargon
  interne), « CV sur mesure » (vague sur ce qui est fait).

## Page

- Titre : **Adapter mon CV à cette offre** — sous-titre : « {poste} · {entreprise} ».
- Barre : **« Relancer le jury »** · **« Supprimer cette adaptation »**.

## Avant le jury

- Titre : **Trois juges, et c'est toi qui tranches**.
- Texte : « Ils lisent ton CV de base contre cette offre et cherchent une raison de te rejeter.
  Chaque objection vise une ligne et propose une correction ; tu la gardes, la modifies ou
  l'écartes. Rien n'est changé sans toi, et rien n'est inventé : une correction qui ajouterait un
  chiffre ou une compétence sans preuve est mise de côté. »
- Les trois Juges (nom / rôle) : **Filtre ATS** — « Les mots-clés de l'offre, les intitulés, les
  dates. » · **Recruteur, 10 secondes** — « Ce qu'il voit d'abord, ce qui le fait passer au
  suivant. » · **Manager technique** — « Ce qu'il creusera en entretien. »
- **« Lancer le jury »** — « Kairo part de ton CV de base ({n} lignes de Mon CV), jamais d'une
  version déjà adaptée. Une passe compte une fiche de ton quota du mois. »
- CV de base vide : « Ton CV n'est pas encore découpé. Enregistre-le dans Mon CV, puis reviens ici. »
- Fonction pas ouverte (179 absente) : « L'adaptation du CV arrive bientôt sur ton compte. »
- Démonstration : « Démonstration : un CV fictif, rien n'est enregistré. »

## Bandeau d'état (au-dessus de la vue scindée)

| État | Texte |
|---|---|
| En file | Le jury lit ton CV. Compte une à deux minutes ; tu peux quitter la page, tout est gardé. En attendant, tu peux corriger une ligne à la main. |
| Quota | Quota du mois atteint : pas de nouveau jury avant le {date}. Tu peux corriger ton CV à la main et générer le PDF. |
| Plafond | Le jury est en pause pour tout Kairo. Corrige ton CV à la main en attendant : le PDF se génère quand même. |
| Coupé | Le jury n'est pas ouvert sur ton compte pour l'instant. Corrige ton CV à la main : le PDF se génère quand même. |
| Erreur | Le jury n'a pas pu lire ton CV. Relance-le ; si ça recommence, corrige à la main. |
| CV de base changé | Ton CV de base a changé depuis ce jury. Relance-le pour repartir de la version actuelle : tes décisions sur ce jury seront effacées. — bouton « Relancer le jury » |

Relancer : confirmation en ligne « Relancer efface les corrections et décisions de ce jury, et
repart de ton CV de base actuel. » → « Relancer » · « Annuler ». Supprimer : « Le copilote
reprendra ton CV de base pour cette offre. » → « Supprimer » · « Annuler ».
Jamais de refus sec : hors quota, la correction à la main et le PDF restent.

## Le CV (colonne de gauche, onglet « CV » sur téléphone)

- Bascule : **« Version adaptée »** · **« CV de base »**.
- Légende : « {n} ligne(s) changée(s), surlignée(s). C'est ce que le PDF montrera. » — rien de
  changé : « Rien de changé pour l'instant. Choisis une ligne pour la corriger à la main. » — CV de
  base : « Ton CV tel que le jury l'a lu. »
- Repère de marge : le nombre d'objections (couleur de la plus grave), pointillé s'il y a un
  conflit, coche quand tout est décidé. Lecteur d'écran, après le texte de la ligne : « 2
  objections, la plus grave : bloquant, conflit entre juges, 1 à décider », « reformulée ».
- En-tête vide : « Ton nom » · « Tes coordonnées : clique ici pour les écrire ».
- Sous la page : **Retirées de la version adaptée** · « Remettre ».

## Le panneau du jury

- Titre **Le jury** ; tri **« Gravité »** · **« Ordre du CV »** ; « Annuler (⌘Z) » · « Rétablir (⇧⌘Z) ».
- **Verdict d'une ligne par Juge** (un clic filtre le panneau sur ce Juge, et ouvre le premier bac
  où il a quelque chose) :

| Plus grave | Verdict |
|---|---|
| bloquant | Te rejetterait en l'état |
| important | Hésiterait |
| mineur | Passerait, à des détails près |
| aucune | Rien à redire |
| jury en file | Lit ton CV… |
| pas de jury (quota, erreur…) | Pas de lecture cette fois |
| Ta demande | {n} correction(s) |

  À droite : « {n} à décider » · « Tout est décidé » · « Rien à décider » · « Aucune objection ».
  Filtre actif : puce « Seulement : {Juge} × ».
- Bacs (onglets) : **Corrections** · **À confirmer** · **Sans correction**, avec leur nombre.
  - À confirmer : « Ces corrections ajoutent un mot que rien dans tes sources ne prouve. Garde-les
    seulement si c'est vrai : « Je confirme » en fait ta parole. »
  - Sans correction : « Le jury a raison, mais rien dans tes sources ne permet de corriger sans
    inventer. Si c'est vrai, écris-le dans Mon CV, ou corrige la ligne toi-même. »
- Vide : « Aucun des trois ne trouve de raison de te rejeter sur cette offre. Tu peux générer le
  PDF tel quel, ou choisir une ligne du CV pour la retoucher. » · pas de jury : « Pas d'objection sur
  cette passe. Choisis une ligne dans le CV pour la corriger à la main : le PDF se génère quand
  même. » · bac vide : « Rien d'autre à décider ici. » / « Rien dans ce bac. »
- Aide clavier (souris seulement) : « j k d'une objection à l'autre · g garder · e écarter ·
  m modifier · ⌘Z annuler ». « g » ne vaut jamais « Je confirme » : une attestation se donne au
  bouton.

## Une Objection

- En-tête : badge de Gravité, Juges (« Recruteur, 10 secondes · Manager technique ») ; sous « Ta
  demande » : rien (le titre du groupe le dit), ailleurs « Tiré de ta demande ».
- La ligne citée, cliquable : « « … » » → la montre dans le CV (nom accessible : « Montrer dans le
  CV : « … » »).
- La raison (une phrase par Juge ; « Recruteur, 10 secondes : … » quand ils sont plusieurs).
- La Correction, en diff : **Reformuler** / **Préciser** (barré = ce qui part, surligné = ce qui
  arrive ; l'un sous l'autre quand tout change) · **Déplacer** : « Avant « … » » / « Toute la
  rubrique {nom} avant {nom}. » · **Retirer** : la ligne barrée, « Retirer cette ligne (et ses
  puces). » · « Repris de ton CV, de tes notes ou de ta demande : … ».
- À confirmer : badge À CONFIRMER + « Mots absents de tes sources : NumPy. » ; le bouton dit
  **« Je confirme »** et la note « « Je confirme » : tu affirmes que c'est vrai. »
- Gestes : **« Garder »** · **« Modifier »** · **« Écarter »**. Modifier : « Ta version de la ligne »,
  « Garder ma version » (ou « Je confirme ma version » si un mot sans source reste, « Toujours
  absents de tes sources : … »).
- D'autres objections visent la même ligne (hors conflit) : « Aussi sur cette ligne : {n} autre(s)
  objection(s) » → ouvre la ligne.
- Décidée (la carte se replie) : « Gardée » · « Confirmée et gardée » · « Ta version est gardée » ·
  « Écartée » · « Remplacée par une autre correction de cette ligne » — puis « Annuler ».
- Sans correction possible, la raison :
  - nombre : « La correction ajoutait « 30 % », qu'aucune source ne donne. »
  - compétence : « La correction ajoutait « Java » à tes compétences, sans preuve dans ton CV. »
  - lien : « La correction ajoutait un lien qui n'est pas dans ton CV. »
  - note : « La correction touchait à une note scolaire : Kairo ne la réécrit jamais. »
  - déplacement : « Le déplacement proposé sortait la ligne de sa rubrique. »
  - coordonnée : « La correction ajoutait une coordonnée : elles ne vont que dans l'en-tête du PDF. »
  - tout le CV : « Elle vise tout le CV : aucune ligne à corriger d'un geste. »
  - suite : « Si c'est vrai, écris-le dans la fiche de la ligne (Mon CV), ou corrige la ligne toi-même. »

## Un Conflit

- Badges : Gravité la plus haute + **CONFLIT** ; « Les juges proposent des corrections qui
  s'excluent : à toi de trancher. »
- Une option par Juge (nom, raison, diff), séparées par « ou » : **« Garder celle-ci »** (« Je
  confirme celle-ci » si un mot sans source) · **« Modifier »** (ta version, qui tranche aussi) ;
  puis **« Écarter les deux »** (« Écarter toutes » au-delà de deux). Aucun raccourci clavier :
  trancher, c'est choisir une option.
- Tranché : « Gardée » / « Écartée : tu as gardé l'autre » — « Annuler ».

## Ce que je veux en plus (en tête du bac « Corrections », une fois le jury lu)

- Libellé **Ce que je veux en plus** ; dans le champ : « « remonte ce projet » ».
- Aide : « Avec tes mots (« mets Jan 2028 ») ; ce que tu écris vaut source. Encore {n} demande(s)
  sur cette passe. » — à 0 : « Deux demandes par passe : relance le jury pour en faire une autre. »
  — en file : « L'IA lit ta demande… » — échec : « La dernière n'a pas pu être lue : corrige à la
  main. » — démonstration : « Démonstration : la demande ne part pas à l'IA. »
- Bouton **« Traduire en corrections »** (⌘↵). Résultat sous **Ta demande : « … »**.

## Une ligne choisie dans le CV (inspecteur)

- « Toutes les objections » (retour, ou Échap) · **La ligne choisie** · son texte · « Dans ton CV de
  base : « … » » si elle a changé · « Retirée de la version adaptée. »
- Correction à la main : **« Modifier la ligne »** · « Monter » · « Descendre » · « Retirer » ·
  « Annuler mes corrections de cette ligne » / « Remettre la ligne ». Formulaire : « Ta version de
  la ligne » → « Enregistrer ».
- **Ce que le jury en dit** — vide : « Le jury n'a rien relevé sur cette ligne. »
- En-tête du PDF (clic sur le nom) : « Ton nom et tes coordonnées ne partent jamais à l'IA : ils ne
  servent qu'au PDF. » · « Nom » · « Coordonnées, séparées par « · » » · « Reprendre l'en-tête de
  mon CV ».

## Fin de parcours (pied du panneau ; collant sous les deux onglets sur téléphone)

- « {n} décidée(s) sur {m} » et sa barre.
- **« Générer le PDF »** → « Génération… » → toast « PDF généré : une page. » ; ensuite
  **« Télécharger »** et **« Régénérer le PDF »**.
- Sous les boutons : « Ce qui n'est pas décidé reste tel quel dans le PDF. » (caché sur téléphone)
  · « Tout est décidé : le PDF montrera exactement l'aperçu. » · « Le copilote joindra ce PDF à ta
  candidature à cette offre, à la place de ton CV. » · « Le PDF ne suit plus tes dernières
  décisions. » (ambre).
- Trop long : « Le CV adapté dépasse une page d'environ {n} lignes. Retire une ligne ou deux (les
  moins utiles pour cette offre), puis régénère. »
- Sans nom : l'en-tête s'ouvre, toast « Écris ton nom dans l'en-tête du PDF. »

## Onglets (téléphone, sous 1100 px)

**Jury** (et le nombre à décider) · **CV**. La ligne citée d'une objection ouvre « CV » sur cette
ligne ; une ligne choisie dans le CV ouvre « Jury » sur elle.

## Messages courts et annonces (lecteur d'écran, poli)

« Jury lancé. » · « Demande envoyée à l'IA. » · « PDF généré : une page. » · « Adaptation
supprimée. » · « Décision annulée. » / « Décision rétablie. » — après chaque geste : « Correction
gardée : l'aperçu est à jour. », « Correction écartée. », « Ta version est gardée. », « Conflit
tranché : l'autre correction est écartée. », « Ligne modifiée. », « Ligne déplacée. », « Ligne
retirée. », « Ligne remise comme dans ton CV de base. », suivi de « {n} décidée(s) sur {m}. »
