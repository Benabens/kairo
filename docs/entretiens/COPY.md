# Entretiens — textes de l'interface (passe `ux-copy`, 19/10/2026)

Tutoiement, phrases courtes, un mot par objet. Aucun nom d'entreprise réel dans les textes ni les
exemples (les placeholders disent ce qu'on attend, pas une entreprise).

## Glossaire (s'ajoute à celui de `DESIGN.md`)

| Mot | Objet | Jamais |
|---|---|---|
| **entretien** | un entretien OU un test passé (test en ligne, entretien technique, superday…) | « interview », « assessment » à l'écran |
| **exercice** | une question d'un entretien (consigne, règles, signature) | « problème », « question » seule |
| **capture** | une image gardée d'un exercice ou d'un entretien | « photo », « screenshot » |
| **réponse** | le code rendu ou retrouvé pour un exercice | « solution » (réservé à l'onglet de l'éditeur) |
| **ressource** | un lien utile (doc, plateforme d'entraînement) | |
| **essai** | un passage enregistré dans « S'entraîner » (code, tests, temps) | « tentative », « run » |
| **mes tests** | les tests Python que la personne écrit elle-même | « cas de test » |
| **candidature** | la carte du Pipeline à laquelle l'entretien est rattaché | « application » |

## Valeurs

- **Type** : Test en ligne · Appel de présélection · Entretien technique · Entretien comportemental ·
  Étude de cas · Superday / dernier tour · Autre.
- **Résultat** : En attente · Réussi · Refusé · Sans nouvelles · Annulé.
- **Difficulté** : Facile · Moyen · Difficile.

## Liste

- Titre : **Entretiens** ; compteur mono à côté.
- Action : **Ajouter un entretien**.
- Vide : « Aucun entretien noté pour l'instant. Ajoute ton prochain test ou entretien : tu y retrouveras
  ses exercices, et tu pourras t'y entraîner. »
- Indisponible (base pas prête) : « Les entretiens ne sont pas encore disponibles. Réessaie plus tard. »
- Rangée : entreprise · poste ; méta « type · plateforme · langage · durée » ; date à droite ; résultat
  en pastille ; « Candidature » quand elle est liée.

## Formulaire

- Titre : **Ajouter un entretien** / **Modifier l'entretien**.
- Champs : Entreprise · Poste · Type · Date · Plateforme (« HackerRank, CodeSignal… ») · Langage
  (« Python ») · Durée (min) · Résultat · Candidature (« Aucune ») · Notes.
- Interrupteur : « Me noter en process chez {entreprise} » — aide : « Kairo te demandera confirmation
  avant de préparer une autre candidature chez eux. »
- Boutons : **Ajouter l'entretien** / **Enregistrer** · Annuler.
- Erreurs : « Indique l'entreprise. » · « Choisis une date. » · « La durée va de 1 à 1 440 minutes. »

## Fiche

- Fil : « Entretiens / {entreprise} ».
- Sections : **Exercices** (compteur) · **Ressources** · **Notes** · **Ce que j'en retiens**.
- Exercice : Signature · Consigne · Code fourni · Règles · Pièges · À retravailler · Question orale ·
  Captures · Mes réponses ; action principale **S'entraîner**.
- Ajouts : **Ajouter un exercice** · **Ajouter des captures** · **Ajouter une réponse** · **Ajouter un lien**.
- Captures, aide : « JPG, PNG ou WebP, 5 Mo au plus. Elles restent privées : toi seul les vois. »
- Captures, erreurs : « « {nom} » n'est pas une image JPG, PNG ou WebP. » · « « {nom} » dépasse 5 Mo. » ·
  « La capture n'a pas pu être envoyée. Réessaie. » · « 200 captures au plus : supprime celles dont tu
  n'as plus besoin. »
- Lien, erreur : « L'adresse doit commencer par https:// ou http://. »
- Suppression en deux temps : **Supprimer l'entretien** → **Confirmer la suppression**, avec
  « Ses exercices, captures, réponses et essais seront supprimés. Ta candidature garde son historique. »
- Rattachement : « Rattaché à ta candidature : l'étape « {étape} » s'ajoute à son parcours. » (« Parcours » est le nom
  de cette section dans la fiche d'une offre : jamais « timeline » à l'écran.)

## S'entraîner

- Fil : « Entretiens / {entreprise} / {exercice} ».
- Moteur : « Python se charge… La première fois, compte quelques secondes. » → « Python 3.13 ·
  pandas 2.3 · numpy 2.2 » ; échec : « Python n'a pas pu se charger. Vérifie ta connexion, puis
  recharge la page. »
- Minuteur : « Temps » + minutes + **Commencer** ; en cours « mm:ss » ; cinq dernières minutes en
  ambre ; au-delà « Temps écoulé » + dépassement. **Recommencer** remet le minuteur à zéro (le code reste).
- Onglets : **Solution** · **Mes tests**.
- Action : **Lancer les tests** (⌘ Entrée) ; pendant « Exécution… » + **Arrêter**.
- Résultats : « Tous tes tests passent (4) » · « 3 tests sur 4 passent » · « Aucun test écrit : ajoute
  une fonction test_… dans Mes tests. » · « Ton code ne s'exécute pas » + l'erreur · « Arrêté après
  20 s : une boucle sans fin ? » ; section **Sortie**.
- Enregistrer : **Enregistrer l'essai** → « Essai enregistré. » ; échec « L'essai n'a pas pu être
  enregistré. Réessaie. »
- Historique **Mes essais** : résultat · date · « 3/4 tests » · temps « sur » la limite ; **Reprendre ce
  code** (avec « Annuler »). Au-delà de 50 : « Les 50 derniers sont gardés ». Vide : « Pas encore d'essai
  enregistré. Lance tes tests, puis enregistre ton essai. »
- Hors Python : « S'entraîner lance du Python dans ton navigateur ; cet entretien est en {langage}. »
- Confidentialité, sous l'éditeur : « Ton code tourne dans ce navigateur. Ton brouillon reste sur cet
  appareil ; tes tests et les essais que tu enregistres vont dans ton compte, visibles de toi seul. »

# Préparation (passe `ux-copy`, 20/10/2026)

## Glossaire

| Mot | Objet |
|---|---|
| **préparation** | ce qu'on sait du recrutement d'une entreprise, tour par tour, et ton plan |
| **tour** | une étape du recrutement (test en ligne, appel RH, entretien technique, tour final, offre) |
| **catégorie** | des entreprises dont le recrutement se ressemble (fonds multi-gérants, teneurs de marché…) |
| **plan** | tes choses à travailler, leur rythme par semaine, tes séances cochées, ton rappel |
| **séance** | une fois où tu as travaillé une chose du plan (une case cochée) |
| **exercice inventé** | écrit par Kairo à partir de ce qui est public — jamais la copie d'un vrai test |

## Les deux niveaux (jamais la même carte, jamais le même mot)

- **Vérifié · source officielle** — le site de l'entreprise (ou de sa plateforme de test) le dit ; lien et date de lecture.
- **Vérifié · tu l'as passé** — un de tes entretiens est rattaché à ce tour (« le 19 oct. 2026 ») ; visible de toi seul.
- **Non officiel · d'après des retours de candidats** — carte à bord pointillé ; sources et dates quand il y en a,
  sinon « Aucune source publique trouvée ».
- Dans un tour vérifié, les retours de candidats sont listés à part, sous « D'après des retours de candidats ».

## Écrans

- Onglets d'Entretiens : **Mes entretiens** · **Préparation**.
- Index : « Ce qu'on sait du recrutement de chaque entreprise, tour par tour, et ton plan pour arriver prêt. »
  Sections : **Tes entreprises** (celles de tes entretiens) puis une par catégorie. Sans fiche : « Pas encore de
  fiche : ce que dit la catégorie ».
- Fiche entreprise : **Calendrier** · **Bon à savoir** · **Le processus, tour par tour** · **Mes exemples** ·
  **Mon plan** · **Ressources officielles**. Pied : « Sources lues le {date}. »
- Tour : « Tour {n} » · titre · niveau · « Pas toujours » quand il est optionnel ; **Pour t'y préparer** (exercices
  inventés par Kairo) ; **Tes exercices de ce tour** ; **À savoir réexpliquer** (tes exercices du test, case « Je
  sais l'expliquer ») ; tour sans code : « Rien à coder : prépare ton parcours, ta motivation, tes dates. »
- Rattacher : « Tu as passé ce tour ? » + **Relier ton entretien du {date}** ; détacher : **Ce n'est pas ce tour**.
- Mes exemples, vide : « Aucun entretien noté chez {entreprise}. Quand tu en passes un, ajoute-le dans Mes
  entretiens : il apparaîtra ici. »
- Plan, vide : « Pas encore de plan. Kairo te propose de quoi démarrer ; tu ajustes ensuite. » **Créer mon plan**.
- Plan : « Cette semaine : {n} séance(s) sur {m} » ; « {n} par semaine » ; « {total} séances depuis le début » ;
  **Ajouter une chose à travailler** ; **Supprimer le plan** (deux temps : « Ton plan et tes séances seront supprimés. »).
- Rappel : « Rappel le {date} » + la raison : « deux semaines avant l'ouverture officielle des candidatures
  ({date}) » · « un an après l'ouverture de l'offre de cette année ({date}), moins deux semaines » · « d'après la
  date de ton test ({date}) : les candidatures ouvrent en général un mois plus tôt ». **Changer la date**.
- Catégorie : **Ce qui est commun** (« Une seule fiche pour l'instant : rien de commun à montrer encore. ») ·
  **Entreprise par entreprise** · **S'entraîner pour cette catégorie**.
- Exercice inventé : badge « Inventé par Kairo » ; « Écrit à partir de ce qui est public sur ce type de tour, jamais
  d'après un vrai test. »
- À faire (Aujourd'hui) : « Préparer les candidatures {entreprise} », à l'échéance du rappel.
- Formulaire d'entretien : **Tour (préparation)** — « Aucun » ; aide : « Ce tour passe en « Vérifié » pour toi,
  avec tes exercices. »
