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
