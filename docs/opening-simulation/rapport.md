# Simulation d'inscription — résultat

78 constats sur 78 conformes.
Base locale, faux Supabase Auth, modèle factice : rien n'est sorti de la machine.


## 1. Aujourd'hui : inscriptions fermées (app ET base)

- ✓ la base est fermée (kairo_config.signup_open = false)
- ✓ un visiteur est renvoyé à la connexion — /login
- ✓ la page ne propose pas d'inscription
- ✓ robots.txt lisible sans session : rien d'indexable hors connexion et pages légales — HTTP 200
- ✓ app fermée : l'adresse d'un tiers est refusée avant tout envoi — Les inscriptions ne sont pas encore ouvertes.
- ✓ aucun courriel parti, aucun compte créé
- ✓ app ouverte mais base fermée : la base refuse la création du compte, message lisible — Le lien n'a pas pu être envoyé. Si tu n'as pas encore de compte, les inscriptions sont peut-être fermées pour le moment ; sinon réessaie dans un instant.
- ✓ Ben reçoit toujours son lien — Lien envoyé. Ouvre ta boîte mail : il expire vite.
- ✓ Ben entre et retrouve ses offres notées — /inbox

## 2. Ouverture (locale) : la base d'abord, puis l'app

- ✓ la page annonce la création du compte à la première connexion
- ✓ le consentement renvoie aux CGU et à la confidentialité
- ✓ Alice demande un lien : même réponse que pour un compte existant — Lien envoyé. Ouvre ta boîte mail : il expire vite.
- ✓ son compte existe (créé par le verrou ouvert)
- ✓ le lien l'amène à l'accueil /bienvenue — /bienvenue
- ✓ tant que le profil manque, toute page ramène à /bienvenue
- ✓ le lien ne sert qu'une fois — /login?error=invalid

## 3. Profil

- ✓ envoi vide : erreurs affichées, rien d'enregistré
- ✓ profil enregistré pour Alice — (['python', 'machine learning', 'data'], ['Paris', 'Zurich'], 'msc')
- ✓ sa première notation est enfilée (rescore, backend sdk) — [('rescore', 'sdk', 'queued')]
- ✓ Inbox : « Notation en cours », pas un faux « Inbox zéro »
- ✓ aucune donnée de Ben à l'écran avant la notation — []

## 4. Premier scan et plafonds d'IA (vrai worker sdk, modèle factice)

- ✓ plafond global à 0 $ : le job attend, aucun appel au modèle — waiting · plafond global atteint : 0.00 $ dépensés ou engagés ce mois-ci + 0.00 $ estimés > 0.00 $ (KAIRO_SPEND_CAP_USD)
- ✓ plafond normal : la première notation aboutit — done ·  · Terminé.
- ✓ au plus 40 offres lues par l'IA (première notation d'un compte gratuit) — 40 offres notées, 2 appels directs
- ✓ l'usage est journalisé au nom d'Alice, coût sous le plafond du plan gratuit (0,50 $) — 40 offres, 2 appels, 0.0011 $
- ✓ aucune offre réservée à Ben ni ajout privé dans la lecture d'Alice — 0 ligne(s)
- ✓ le prompt envoyé au modèle porte le profil d'Alice, rien de Ben — []
- ✓ Inbox d'Alice : ses offres notées, rien de Ben
- ✓ aucune donnée de Ben à l'écran après la notation — []
- ✓ jeton de session d'Alice lu dans son cookie (pour les essais directs)
- ✓ renotation suivante : par lot, limitée au quota du jour (10 offres) — 10 offres, 1 requête(s) de lot
- ✓ quota du jour épuisé : le job attend demain, aucun appel au modèle — waiting · quota free atteint : 10 offre(s) notée(s) aujourd'hui sur 10
- ✓ redemander en boucle ne crée pas de job de plus

## 4 bis. Tentatives d'un compte pour dépasser ses droits

- ✓ jobs réservés au propriétaire refusés (score, deadlines, requirements, apply_plan)
- ✓ sans effet : s'inscrire Pro en base — HTTP 403
- ✓ sans effet : passer Pro par mise à jour — HTTP 403
- ✓ sans effet : écrire un job à la main (backend claude-cli) — HTTP 403
- ✓ sans effet : effacer son usage — HTTP 403
- ✓ sans effet : s'écrire un usage négatif — HTTP 403
- ✓ sans effet : s'écrire une note — HTTP 403
- ✓ sans effet : rouvrir les inscriptions / lire la config — HTTP 403
- ✓ sans effet : relever sa limite de débit — HTTP 403
- ✓ sans effet : vider ses compteurs de débit — HTTP 403
- ✓ refusé par la base : gonfler son profil pour gonfler le prompt (recherche de 50 000 caractères) — HTTP 400
- ✓ refusé par la base : 500 mots-clés — HTTP 400
- ✓ refusé par la base : une offre privée au titre de 50 000 caractères — HTTP 400
- ✓ une offre poussée « dans le catalogue » naît privée : visible d'elle seule, empreinte à part — HTTP 201 · added_by = elle

## 5. Isolation : Alice cherche les données de Ben

- ✓ balayage de 32 tables et vues avec le jeton d'Alice : rien de Ben — 6 lisible(s), toutes à elle ou publiques
- ✓ catalogue vu par Alice : les 70 offres des sources ouvertes, plus sa propre offre privée — HTTP 200, 70 partagées, 1 privée(s)
- ✓ le catalogue ne porte aucune colonne personnelle (notes, éligibilité, alertes)
- ✓ 33 fonctions appelées sans argument avec son jeton : rien de Ben dans les réponses — seul kairo_owner_id rend l'identifiant du propriétaire (pas un secret)
- ✓ sans effet : modifier le profil de Ben — HTTP 200
- ✓ sans effet : modifier une candidature de Ben — HTTP 200
- ✓ sans effet : supprimer les candidatures de Ben — HTTP 200
- ✓ sans effet : réécrire une note de Ben — HTTP 403
- ✓ sans effet : écrire une note au nom de Ben — HTTP 403
- ✓ sans effet : candidater au nom de Ben — HTTP 403
- ✓ sans effet : se rattacher l'ajout privé de Ben — HTTP 403
- ✓ sans effet : modifier l'offre privée de Ben — HTTP 200
- ✓ sans effet : lire le profil chiffré de Ben — HTTP 200
- ✓ sans effet : modifier un contact de Ben — HTTP 200
- ✓ sans effet : supprimer les contacts de Ben — HTTP 200
- ✓ « tout supprimer » dans le catalogue : seule sa propre offre privée part — HTTP 200, 1 ligne(s)
- ✓ sans session (clé publique seule) : aucune table lisible
- ✓ « Scanner maintenant » refusé côté serveur pour Alice — HTTP 403
- ✓ écrans d'Alice (Aujourd'hui, Inbox, Pipeline, Réseau, Réglages) : rien de Ben
- ✓ Réglages d'Alice : ni réglage sans effet, ni détail interne (fournisseur, tokens, coût, sortie du worker)
- ✓ clé Stripe de test + inscriptions ouvertes : aucun paiement possible (la carte 4242 donnerait le Pro à tous) — HTTP 503 · bouton « Pro — bientôt »
- ✓ aucune erreur JavaScript pendant le parcours d'Alice

## 6. Les données de Ben après tout cela

- ✓ empreinte de toutes les données de Ben inchangée
- ✓ Ben voit toujours ses notes, pas celles d'Alice
- ✓ Pipeline de Ben intact

## 6 bis. Une offre de Ben passe d'une source fermée à une source ouverte

- ✓ avant : invisible d'Alice (source fermée)
- ✓ après : visible d'Alice, sans les exigences ni la description lues sur la source fermée — HTTP 200 · exigences : None
- ✓ la note de Ben sur cette offre reste à Ben

## 7. Refermer

- ✓ base refermée : un nouvel inscrit est refusé — Le lien n'a pas pu être envoyé. Si tu n'as pas encore de compte, les inscriptions sont peut-être fermées pour le moment ; sinon réessaie dans un instant.
- ✓ base refermée seule : Alice, déjà inscrite, entre toujours — /
- ✓ app refermée (KAIRO_SIGNUP_OPEN retiré) : la session d'Alice n'entre plus — /login?error=forbidden
