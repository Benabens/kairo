# « Mon CV » — textes de l'interface (skill ux-copy, 20/10/2026)

Tutoiement, phrases courtes, un mot par objet (glossaire : `CONTEXT.md` › Mon CV, et `DESIGN.md`).
Boutons = un verbe et son objet. États vides = ce que c'est, pourquoi c'est vide, quoi faire.
Erreurs = ce qui s'est passé, et le geste qui débloque. Aucun identifiant interne à l'écran.

## Page

- Titre : **Mon CV** — sous-titre : « Chaque ligne de ton CV, prête à être racontée en entretien. »
- Barre : « Relire mon CV » · « Proposer les fiches (N) » · « Exporter » ▾ (« Copier pour un agent IA », « Copier en Markdown », « Imprimer ou enregistrer en PDF »).

## États vides

| Cas | Texte | Action |
|---|---|---|
| Pas de CV déposé | Ton CV n'est pas encore dans Kairo. Dépose-le en PDF dans Réglages › Copilote : Kairo le découpe ligne par ligne, et tu prépares chaque ligne pour l'entretien. | « Déposer mon CV » · « Coller le texte de mon CV » |
| CV déposé, pas encore lu | Ton CV est déposé. Kairo le lit dans ton navigateur et te propose un découpage que tu corriges avant de l'enregistrer. | « Lire mon CV » |
| Fonction pas encore ouverte (165 absente) | « Mon CV » arrive bientôt sur ton compte. Ton CV déposé t'attend dans Réglages › Copilote. | — |
| Démonstration | Démonstration : un CV fictif, rien n'est enregistré. | — |

## Découpage

- Titre « Corrige le découpage ». Aide : « Une ligne, c'est ce que tu racontes d'un bloc en entretien. Recolle une puce coupée en deux, change le type d'une ligne, supprime ce qui n'en est pas une. L'en-tête (nom, coordonnées) n'est jamais enregistré. »
- Déjà des fiches : « Tes fiches sont gardées : une ligne retrouvée garde la sienne, une ligne préparée qui n'est plus dans ton CV passe « hors du CV actuel ». »
- Types : En-tête · Formation · Expérience · Puce · Projet · Compétences · Activité.
- Gestes : « Recoller à la ligne du dessus » · « Supprimer la ligne ». Pied : « N lignes à préparer » · « Annuler » · « Enregistrer le découpage ».
- Erreurs : « Ce PDF ne contient pas de texte lisible, c'est peut-être un scan. Colle le texte de ton CV à la place. » · « Ton CV n'a pas pu être ouvert. Dépose-le à nouveau dans Réglages › Copilote. »

## Fiche d'une ligne

- « Proposer une fiche » / « Proposer à nouveau ». Aide : « L'IA ne lit que les lignes de ton CV, ce que tu écris ici et ton profil candidat (sans tes notes). Chaque fait cite sa source ; un chiffre qu'aucune source ne donne est écarté. »
- Sections : **Ce que tu sais** (« Contexte, chiffres exacts, ce que tu as fait toi, ce qui a raté… L'IA s'en sert comme source. ») · **Histoire** (Situation · Objectif · Ce que j'ai fait · Résultat) · **Chiffres à savoir défendre** (Chiffre · Ce qu'il mesure · Comment le défendre) · **Liens** (« Kairo ne propose que les liens écrits dans ton CV. ») · **Diagramme** · **Questions probables** (Technique · Comportementale · Ta réponse) · **Pièges** (Ne dis pas · Dis plutôt · Pourquoi) · **À ne pas affirmer** (Affirmation · Pourquoi).
- Marques : badge PROPOSITION ; badge À CONFIRMER, avec la raison (« Aucune source vérifiée » ou « 15 : aucune source ne donne ce chiffre ») ; « Source : ta ligne « … » » / « Source : tes notes « … » » / « Lu dans ton CV ».
- Gestes : sur une proposition « Garder » · « Modifier » · « Écarter » — « Je confirme » au lieu de « Garder » quand le fait est À CONFIRMER (la personne affirme qu'il est exact : il devient le sien) ; sur ton texte « Modifier » · « Supprimer ».
- L'IA, jamais « le modèle », à l'écran (glossaire, `docs/DESIGN-SYSTEM.md` § 5).

## États d'une proposition

| État | Texte |
|---|---|
| En file | En file : la fiche arrive dans quelques minutes, tu peux quitter la page. |
| Quota | Quota du mois atteint : de nouvelles propositions à partir du {date}. Tu peux écrire ta fiche toi-même. |
| Plafond | Propositions en pause pour tout Kairo. Réessaie demain ; tu peux écrire ta fiche toi-même. |
| Coupé | Les propositions ne sont pas ouvertes sur ton compte pour l'instant. Tu peux écrire ta fiche toi-même. |
| Erreur | La proposition a échoué. Réessaie ; si ça recommence, écris ta fiche toi-même. |

## Hors du CV actuel

« Ces lignes ne sont plus dans ton CV, mais tu les avais préparées : leur fiche est gardée. » Geste : « Supprimer avec sa fiche ».

## Préparer un entretien (depuis une candidature)

- Bouton de la fiche d'offre : « Préparer l'entretien ».
- Titre « Préparer l'entretien » — « {poste}, {entreprise} » — « Famille de poste : {famille}, lue dans l'offre. »
- **Les lignes à raconter** : « Choisies par les mots qu'elles partagent avec l'annonce. Épingle celles que tu veux raconter, écarte les autres. » Raison : « Mots en commun : c++, latence » ou « Histoire de base ». Gestes : « Épingler » · « Écarter » · « Remettre ».
- **Questions probables** : réponse d'une question commune « gardée pour tous tes entretiens ».
- **Tes questions pour cet entretien** : « Ajouter une question ».
- Action principale : « S'entraîner ».

## Entraînement

- « Question {n} sur {total} ». Champ « Ta réponse » — « Réponds comme à l'oral, sans regarder ta fiche. »
- « Voir ma réponse préparée » → « Question suivante » / « Terminer ».
- Sans réponse préparée : « Pas encore de réponse préparée. » → « Garder ma réponse ».
- Fin : « Entraînement terminé : {n} réponses. Elles sont gardées dans cette préparation. »

## Messages courts

« Découpage enregistré : {n} lignes. » · « Proposition demandée pour {n} lignes. » · « Copié : colle-le dans ton agent IA. » · « Enregistré. »
