# Kairo

Le CRM de recherche de stage, d'emploi et de programmes d'une personne : offres collectées, candidatures suivies, réseau, échéances. Le glossaire de l'interface (signal, offre, annonce, candidature, contact, organisation, rappel) est dans `DESIGN.md` § « UX writing » ; ce fichier tient les termes du domaine qui demandent une définition serrée. Les règles d'implémentation vivent dans `CLAUDE.md` et `docs/`.

## Langage

### Entreprises

**Entreprise** :
L'employeur d'une offre tel que le compte le reconnaît : son nom normalisé, plus les alias explicites que le compte a posés sur son organisation dans le Réseau. Deux noms ne désignent la même entreprise que par égalité de nom normalisé ou par un alias explicite, jamais par ressemblance.
_Avoid_ : boîte, société (dans le code, `employerKey` du plafond de candidatures compare encore les noms exacts)

**Historique** (d'une entreprise) :
Les candidatures du compte dans une entreprise, de la plus récente à la plus ancienne, chacune avec son étape atteinte et son issue.
_Avoid_ : passé, antécédents

### Candidatures

**Candidature** :
Une offre que la personne suit, du Wishlist jusqu'à l'offre ou au refus (une carte du Pipeline).
_Avoid_: application (dans l'interface), dossier

**Étape** :
Un fait daté de l'histoire d'une candidature (envoyée, test en ligne reçu, entretien, refus…) ; la colonne du Pipeline se déduit de la dernière.
_Avoid_: statut (pour l'étape elle-même), événement

**Entretien (page Entretiens)** :
Un entretien ou un test déjà PASSÉ, gardé pour s'en souvenir et s'entraîner (exercices, réponses, captures).
_Avoid_: échéance (pour ce qui est passé)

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

### Recandidature

**Délai de recandidature** :
L'attente qu'une entreprise impose entre deux candidatures. Il vient soit d'une annonce, avec sa phrase citée mot pour mot, soit de la personne, qui le note sur l'entreprise — et alors c'est le sien qui compte. Jamais deviné.
_Avoid_ : cooldown, cool-off, période de carence

**Règle de saison** :
Une annonce qui limite les candidatures par saison, par cycle ou par an (« one application per role each year », « reapply when the next recruitment season begins »). Elle ne donne pas de date : Kairo la cite, la personne juge.

**Date de recandidature** :
Le jour où le délai de recandidature est écoulé, compté depuis la dernière trace datée de la dernière candidature terminée (le refus, s'il est daté). Une candidature en cours n'en fait partir aucune. Sans délai connu, il n'y en a pas.

**Repostuler** :
La liste des offres ouvertes, bien notées pour le compte, des entreprises dont la dernière candidature terminée est un refus, sans candidature en cours, et dont la date de recandidature est passée. Une proposition : rien n'est envoyé ni ajouté sans la personne.

### Échéances

**Échéance** :
Ce que la personne doit faire, ou à quoi elle doit être, et quand : un entretien, un test en ligne, une date limite de candidature, une relance qu'elle a programmée, autre chose.
_Avoid_: deadline, tâche, rappel (le rappel est celui d'un contact du Réseau)

**Rendez-vous / À rendre** :
Les deux façons d'avoir lieu d'une échéance : un rendez-vous commence à son heure (entretien) ; ce qui est à rendre l'est avant sa date limite (test en ligne, candidature).

**Quand** :
Ce que l'on sait de la date d'une échéance : précise (jour et heure), au jour, approximative (« ~ », montrée comme telle), ou sans date.
_Avoid_: date estimée, date devinée

**Jour prévu** :
Le jour où la personne compte faire une échéance à rendre (« à faire mercredi »), distinct de sa date limite.
_Avoid_: créneau (réservé à une plage horaire écrite telle quelle dans la note)

**Date limite de candidature** :
La date de l'annonce après laquelle on ne peut plus postuler ; elle vient du catalogue et ne compte que tant que la candidature n'est pas envoyée.

**Relance programmée** :
Une relance que la personne a datée elle-même ; seule elle est une échéance. La relance suggérée par Kairo après l'envoi reste dans « À faire ».
_Avoid_: relance automatique

**Bilan** :
Le texte libre que la personne colle (« Fait / Mardi 20/10… / Plus tard / En attente de réponse / Refus ») pour mettre ses échéances et ses candidatures à jour d'un coup.
_Avoid_: import, note (la note est celle de la Capture)

**Lecture du bilan** :
Ce que Kairo tire d'un bilan — échéances, échéances faites, candidatures en attente ou refusées —, chaque élément avec sa citation ; rien n'est écrit avant que la personne la valide.
_Avoid_: extraction (dans l'interface)

**Rattachement** :
Le lien entre une échéance et une candidature, par le nom de l'entreprise ou un alias explicite de son organisation dans le Réseau, jamais par ressemblance.
