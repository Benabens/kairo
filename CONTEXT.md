# Kairo — candidatures

Le vocabulaire du suivi des candidatures d'un compte : ce qu'il a envoyé, où, jusqu'où c'est allé, et quand il peut retenter. Glossaire seulement ; les règles d'implémentation vivent dans `CLAUDE.md` et `docs/`.

## Entreprises

**Entreprise** :
L'employeur d'une offre tel que le compte le reconnaît : son nom normalisé, plus les alias explicites que le compte a posés sur son organisation dans le Réseau. Deux noms ne désignent la même entreprise que par égalité de nom normalisé ou par un alias explicite, jamais par ressemblance.
_Avoid_ : boîte, société (dans le code, `employerKey` du plafond de candidatures compare encore les noms exacts)

**Historique** (d'une entreprise) :
Les candidatures du compte dans une entreprise, de la plus récente à la plus ancienne, chacune avec son étape atteinte et son issue.
_Avoid_ : passé, antécédents

## Candidatures

**Candidature envoyée** :
Une candidature partie chez l'employeur : étape « Envoyée » ou au-delà, ou une issue posée. Une offre de la Wishlist ou un dossier en préparation n'en est pas une. À l'écran : « Déjà postulé » (les mots de Ben).
_Avoid_ : soumise

**Candidature en cours** :
Une candidature envoyée sans issue.

**Issue** :
Ce qui clôt une candidature envoyée : refus, sans nouvelles, ou offre. « Ignorée » n'est pas une issue : c'est un tri de l'Inbox.

**Étape atteinte** :
L'étape la plus avancée qu'une candidature a franchie (envoyée, relancée, réponse, test en ligne, appel, entretien technique, dernier tour, offre), quelle que soit l'étape courante.

**Blocage** :
L'étape atteinte d'une candidature refusée ou restée sans nouvelles — où elle s'est arrêtée (« refus après le test en ligne », « refus sur dossier »).
_Avoid_ : échec

**Double candidature** :
Une candidature préparée ou envoyée dans une entreprise où une autre candidature est en cours. Elle se signale, elle ne se bloque jamais.

## Recandidature

**Délai de recandidature** :
L'attente qu'une entreprise impose entre deux candidatures. Il vient soit d'une annonce, avec sa phrase citée mot pour mot, soit de la personne, qui le note sur l'entreprise — et alors c'est le sien qui compte. Jamais deviné.
_Avoid_ : cooldown, cool-off, période de carence

**Règle de saison** :
Une annonce qui limite les candidatures par saison, par cycle ou par an (« one application per role each year », « reapply when the next recruitment season begins »). Elle ne donne pas de date : Kairo la cite, la personne juge.

**Date de recandidature** :
Le jour où le délai de recandidature est écoulé, compté depuis la dernière trace datée de la dernière candidature terminée (le refus, s'il est daté). Une candidature en cours n'en fait partir aucune. Sans délai connu, il n'y en a pas.

**Repostuler** :
La liste des offres ouvertes, bien notées pour le compte, des entreprises dont la dernière candidature terminée est un refus, sans candidature en cours, et dont la date de recandidature est passée. Une proposition : rien n'est envoyé ni ajouté sans la personne.
