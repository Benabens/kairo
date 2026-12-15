# Kairo

Le CRM de recherche de stage, d'emploi et de programmes d'une personne : offres collectées, candidatures suivies, réseau, échéances. Le glossaire de l'interface (signal, offre, annonce, candidature, contact, organisation, rappel) est dans `DESIGN.md` § « UX writing » ; ce fichier tient les termes du domaine qui demandent une définition serrée. Les règles d'implémentation vivent dans `CLAUDE.md` et `docs/`.

## Langage

### Offres

**Signal** :
Une offre que la personne n'a pas encore triée.
_Avoid_: lead, nouveauté

**Offre** :
Un poste, un programme ou un événement du catalogue, tel que Kairo le tient.
_Avoid_: job, opportunité (en UI)

**Annonce** :
La page d'origine d'une offre, chez l'employeur ou une plateforme.
_Avoid_: posting, lien

### Recherche en labo

**Programme de recherche** :
Une offre de l'espace Programmes : un séjour d'été dans un laboratoire d'université ou d'institut public, ouvert sur candidature, avec sa page officielle, sa date limite et ses conditions d'éligibilité. Tenu par Kairo d'après un registre de programmes choisis à la main, jamais déduit d'une annonce d'emploi.
_Avoid_ : stage de recherche (un stage reste un stage), summer school (des cours, pas un labo), programme d'excellence

**Condition d'éligibilité** :
Ce qu'un programme de recherche exige de qui postule, citée mot pour mot sur sa page officielle : être inscrit dans un établissement précis (ou ne pas l'être), dans un pays, avoir une nationalité ou une résidence, en être à une année d'études, à un niveau, ou appartenir à un public réservé (genre, minorité, première génération : condition `restricted_group`, toujours à vérifier, Kairo ne connaît pas ce public). Le droit au travail (visa) n'en est pas une.
_Avoid_ : critère, prérequis, exigence (réservé aux annonces d'emploi et de stage)

**Éligibilité** (d'un programme de recherche, pour un compte) :
Éligible, non éligible ou à vérifier : ses conditions confrontées à ce que le compte a déclaré. Non éligible seulement quand une condition citée et le profil se contredisent ; profil muet, établissement non reconnu ou condition que Kairo ne sait pas lire : à vérifier. Un programme non éligible n'est jamais caché, il descend.
_Avoid_ : admissibilité, verdict (en UI)

**Établissement reconnu** :
L'école déclarée par le compte, quand elle est égale (sans casse, accents ni ponctuation) à l'un des noms qu'écrit le registre pour un établissement. Sinon elle n'est reconnue comme aucun, jamais par ressemblance.
_Avoid_ : école devinée

**Dossier académique** :
Ce qu'un programme de recherche demande en plus du formulaire : lettres de recommandation, lettre de motivation (statement of purpose), relevé de notes, nom d'un encadrant. Ce sont des tâches de la personne ; Kairo ne les rédige ni ne les remplit.
_Avoid_ : pièces jointes

**Responsable de labo** :
La personne qui dirige un laboratoire et peut y accueillir un stagiaire, telle que le compte l'a trouvée et saisie (nom, établissement, page, et son identifiant ORCID ou OpenAlex s'il le donne). Kairo n'en trouve jamais un lui-même et ne cherche jamais un chercheur par son nom.
_Avoid_ : prof (en UI), contact (réservé au Réseau), PI

**Demande à un labo** :
La candidature spontanée d'un compte auprès d'un responsable de labo, pour un stage de recherche d'été à une période qu'il donne. Une carte du Pipeline comme une autre (de Repéré à Candidaté quand la personne l'a envoyée), dont la page du labo tient lieu d'annonce.
_Avoid_ : candidature spontanée (trop large), cold email

**Publication** (d'un responsable de labo) :
Un article public de cet auteur, lu dans une base ouverte par son identifiant — jamais par son nom. Seules ses données publiques (titre, année, lien, résumé) sont gardées.
_Avoid_ : papier

**Brouillon** (d'une demande à un labo) :
Le premier e-mail court et sa variante LinkedIn, écrits par le modèle mais vérifiés par le code : les publications citées par leur titre exact, rien que des faits du compte, aucun nombre inventé. Kairo ne l'envoie jamais : la personne le copie ou l'ouvre dans sa messagerie.
_Avoid_ : message, mail (en UI)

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

**Même poste** :
Une candidature envoyée dans la même entreprise sur un poste au même intitulé comparable (sans casse, accents, ponctuation, mention de genre ni année : le stage d'été 2027 est le même que celui de 2026). Égalité seulement : une autre ville ou une autre saison dans l'intitulé, c'est un autre poste. Il se dit plus fort que le reste de l'historique ; après un refus, Kairo demande avant de préparer un dossier (encore en cours, c'est une double candidature : dite, jamais retenue).
_Avoid_ : même offre (une offre est une ligne du catalogue), doublon

**Page Entreprises** :
Le tableau de toutes les candidatures du compte, une ligne chacune, groupées par entreprise sous une ligne de synthèse (la dernière issue, le délai, repostuler dès le…). Un entretien noté dans Entretiens sans candidature dans Kairo y a sa ligne.

**Double candidature** :
Une candidature préparée ou envoyée dans une entreprise où une autre candidature est en cours. Elle se signale, elle ne se bloque jamais.

**Test en ligne** :
Une épreuve à passer seul sur une plateforme (HackerRank, CodeSignal…), souvent avant une date.
_Avoid_: OA, assessment, test technique

**En process** :
Le fait, posé par entreprise, que la personne y est déjà engagée dans un recrutement.
_Avoid_: en cours, actif

### Entretien : ce qui s'y est dit

**Question posée** :
Ce que l'intervieweur a demandé pendant un entretien, gardé comme un exercice de cet entretien : une question, un exercice. Une relance sur le même sujet reste dans la même question.
_Avoid_ : prompt, item

**Transcription** :
Le texte de ce qui s'est dit pendant un entretien, réplique par réplique, débarrassé du bruit de la reconnaissance vocale. Le texte d'origine est gardé entier pour qui le demande (Claude, l'export du compte), jamais montré dans l'app.
_Avoid_ : script, verbatim, transcript (en UI)

**Réplique** :
Une prise de parole de la Transcription, avec son moment et sa voix : « Moi » (la personne) ou « Eux » (l'intervieweur, quel que soit leur nombre). Une voix qu'on ne sait pas attribuer n'est pas devinée.
_Avoid_ : message, segment, fragment

**Moment** :
Un passage nommé de la Transcription : une Question posée, la présentation du poste, un échange libre ou la fin de l'appel. Un silence n'en est pas un, et ne se signale pas.
_Avoid_ : chapitre, séance (réservé à l'Entraînement)

**Ce que j'ai répondu** :
La réponse que la personne a donnée à une Question posée, dans ses mots. Masquée tant qu'elle ne la demande pas.
_Avoid_ : ma solution

**Réponse de référence** :
Ce qu'une bonne réponse à une Question posée contient, écrite par Kairo à la demande de la personne, pour un compte abonné. À l'écran : « Réponse », masquée, révélée à part de la sienne. Elle ne sait rien de ce que la personne a répondu et ne la note pas.
_Avoid_ : correction, corrigé, réponse suggérée, réponse modèle (la réponse que la personne se prépare dans l'Entraînement)

**Compte rendu** :
Ce qu'il faut retenir d'un entretien transcrit : les points clés, la suite annoncée, ce qui est resté en suspens. Chaque point vient de ce qui a été dit.
_Avoid_ : synthèse, notes (les Notes sont celles de la personne)

**Copilote** :
Une app d'écoute EXTERNE à Kairo, qui met un entretien par écrit ; Kairo en importe l'export. Le nom ne désigne plus rien dans Kairo : l'ancien assistant de candidature qui le portait a été retiré le 02/12/2026. Ce que cette app souffle pendant l'appel n'est jamais importé.
_Avoid_ : copilote pour une fonction de Kairo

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
Ce que la personne doit faire, ou à quoi elle doit être, et quand : un entretien, un test en ligne, une relance qu'elle a programmée, la prochaine étape d'un levier, un rappel de préparation, autre chose. Passée (sa date dépassée, ou sa candidature close ou plus loin), elle sort de la liste : jamais « en retard ». La date limite d'une offre n'en est pas une (28/10 : l'Inbox la filtre).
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
Une relance que la personne a datée elle-même ; seule elle est une échéance. La relance suggérée par Kairo après l'envoi vit dans la fiche de la candidature (« Prochaine action »), jamais en liste.
_Avoid_: relance automatique

**Bilan** :
Le texte libre que la personne colle (« Fait / Mardi 20/10… / Plus tard / En attente de réponse / Refus ») pour mettre ses échéances et ses candidatures à jour d'un coup.
_Avoid_: import, note (la note est celle de la Capture)

**Lecture du bilan** :
Ce que Kairo tire d'un bilan — échéances, échéances faites, candidatures en attente ou refusées —, chaque élément avec sa citation ; rien n'est écrit avant que la personne la valide.
_Avoid_: extraction (dans l'interface)

**Rattachement** (d'une échéance) :
Le lien entre une échéance et une candidature, par le nom de l'entreprise ou un alias explicite de son organisation dans le Réseau, jamais par ressemblance.

### Leviers

**Levier** :
Ce que la personne fait, en dehors de ses candidatures, pour renforcer son dossier : une compétition, un projet de recherche en labo, la préparation d'un test en ligne, un projet perso, une certification ou un cours. Il est pas commencé, en cours, fait ou abandonné.
_Avoid_: action, objectif, side project, « booster » (en UI)

**Prochaine échéance** (d'un levier) :
Le prochain jour qui compte pour un levier, et ce qu'il y a à faire ce jour-là (« fin du round 2 »). Elle vit dans le levier, jamais recopiée en échéance ; elle passe dans Échéances et Aujourd'hui tant que le levier n'est ni fait ni abandonné.

**Sert pour** :
Les entreprises (par leur nom) et les candidatures qu'un levier doit renforcer, choisies par la personne, jamais déduites.

**Lié à** :
L'objet de Kairo qu'un levier EST ou PRÉPARE : l'offre d'un hackathon ou d'un programme de recherche (ajoutée depuis sa fiche), ou un entretien de la page Entretiens. Un seul.

**Suggestion** (de levier) :
Un levier connu (IMC Prosperity, ICPC…) proposé en un clic, tiré d'une liste tenue à la main avec la page officielle de chacun ; elle ne porte jamais de date.

**Fiche de veille** :
Un post (LinkedIn surtout) que la personne a gardé parce qu'il dit quoi apprendre : un résumé court, les compétences qu'il cite, sa source et sa date. Elle vit dans Leviers › Veille compétences.
_Avoid_ : post, article, note de veille

**Compétence citée** :
Une compétence ou un outil nommé en toutes lettres par une Fiche de veille ; jamais déduite du sujet. « Les plus citées » les compte sur toutes les fiches du compte.
_Avoid_ : tendance, compétence demandée (c'est celle des offres, ci-dessous)

**Fiche cible** :
Une Fiche de veille qui porte un Rôle visé : « ce que je viserais pour devenir <rôle> », avec la priorité de chaque compétence, les projets à faire et ses sources. À ne pas confondre avec les Cibles du profil (Mon CV).
_Avoid_ : cible (seul), roadmap, objectif

**Rôle visé** :
L'intitulé de poste d'une Fiche cible (« AI Engineer »). Ses mots, sans année ni niveau (stage, junior, senior…), désignent les Offres du rôle.

**Offres du rôle** :
Les offres que le compte voit, encore ouvertes et sans doublon, dont le titre contient chaque mot du Rôle visé (au singulier ou au pluriel, ou sous un autre nom tenu par Kairo : « AI » = « Artificial Intelligence »). Une règle sur le titre seul, jamais sur la description.
_Avoid_ : offres similaires, offres recommandées

**Compétence demandée** :
Une compétence du vocabulaire de Kairo nommée dans le titre ou le texte d'une Offre du rôle. Elle compte une fois par offre ; son chiffre est un nombre d'offres, jamais un poids.
_Avoid_ : tendance, score de compétence, compétence citée (celle des fiches)

**Compétence acquise** :
Une compétence que la personne a déjà, au sens de Kairo : un sujet de Mes compétences qui a du contenu (cours écrit, ajout ou ligne de CV reliée), ou une compétence nommée dans une ligne de son CV de base. Jamais déduite d'autre chose.

**Prochaine compétence** :
La Compétence demandée par le plus d'Offres du rôle qui n'est pas une Compétence acquise ; à égalité, la plus prioritaire dans la Fiche cible. Elle vient toujours avec son pourquoi chiffré (« demandée dans 21 offres sur 48, absente de tes compétences »).
_Avoid_ : prochain skill (en UI), recommandation

### Suivi par e-mail

**E-mail de recruteur** :
Un e-mail qu'un employeur, ou une plateforme de recrutement en son nom, envoie à la personne au
sujet d'une de ses candidatures.
_Avoid_: mail, réponse (« message » seulement dans le code)

**Plateforme de recrutement** :
Un service qui écrit au nom de l'employeur : outil de candidature (Greenhouse, Lever, Workday…),
plateforme de test, prise de rendez-vous.
_Avoid_: ATS (en UI)

**Rattachement** (d'un e-mail) :
Le lien entre un e-mail de recruteur et UNE candidature : par le domaine de l'employeur, ou par
son nom (ou un alias déclaré) écrit dans l'e-mail. Jamais par ressemblance ; plusieurs
candidatures possibles, c'est un rattachement ambigu. Rattacher n'est pas prouver l'expéditeur.
_Avoid_: matching, association

**Lecture** :
Ce que Kairo comprend d'un e-mail : accusé de réception, refus, invitation à un entretien, test
en ligne, offre, ou rien à faire.
_Avoid_: classification, catégorie (en UI)

**Citation** :
La phrase de l'e-mail, recopiée mot pour mot, qui justifie une lecture, une date ou un lien.
Sans citation retrouvée dans l'e-mail, la lecture n'est jamais appliquée seule.
_Avoid_: extrait, preuve

**Expéditeur authentifié** :
Un e-mail dont le domaine d'expédition est prouvé par le serveur qui l'a reçu (DMARC, ou DKIM
aligné sur l'adresse affichée).
_Avoid_: expéditeur vérifié, de confiance

**Domaine connu** :
Un domaine d'expédition prouvé pour un employeur : celui de son annonce, ou un domaine dont la
personne a déjà appliqué un e-mail pour cette entreprise. Un domaine qui ressemble seulement au
nom ne l'est pas.
_Avoid_: domaine de confiance, domaine officiel

**Effet** :
Ce qu'une lecture change dans Kairo : une étape ajoutée à la candidature, son échéance,
« en process » posé.
_Avoid_: action

**Appliqué seul** / **À vérifier** / **Noté** :
Le sort d'un e-mail lu : son effet est posé sans attendre (et s'annule), ou il attend l'accord de
la personne, ou il n'a aucun effet et reste seulement au journal.
_Avoid_: auto, proposé, ignoré (en UI)

**Journal du courrier** :
La liste des e-mails de recruteurs lus par Kairo et de ce qu'il en a fait (écran « Courrier »).
_Avoid_: historique, log

**Boîte connectée** :
La boîte Gmail d'un compte, connectée en un clic (« Connecter Gmail », 177) et lue en lecture
seule par le worker ; celle du propriétaire par son Mac. Le jeton est scellé hors de la base.
_Avoid_: synchronisation, intégration Gmail

**Adresse de suivi** :
L'adresse personnelle et secrète à laquelle une personne fait suivre ses e-mails de recruteurs.
_Avoid_: adresse de transfert, alias

**Candidature trouvée** :
Une candidature que Kairo retrouve dans un e-mail de recruteur qui ne se rattache à aucune
candidature du compte : employeur et intitulé cités mot pour mot, datée de l'e-mail. Ajoutée seule
au Pipeline quand tout est prouvé (expéditeur authentifié, employeur prouvé, citation), sinon
« à vérifier » ; la même déjà dans Kairo reçoit l'e-mail, jamais une seconde carte.
_Avoid_: candidature importée, détectée, découverte (en UI)

**Employeur prouvé** :
L'e-mail vient d'une plateforme de recrutement (ou d'un relais connu, LinkedIn « jobs-noreply »),
ou d'un domaine d'une annonce de cet employeur. Un domaine qui reprend seulement le nom ne prouve
rien.
_Avoid_: employeur vérifié

**Rattrapage** :
La relecture des mois passés de la boîte Gmail (`mail_sync.py backfill`), semaine par semaine,
reprenable. N'existe pas pour l'adresse de suivi.
_Avoid_: import, backfill (en UI)

### Réseau : chemins vers une entreprise

**Toi** :
Le compte lui-même, point de départ de tout chemin. Ce que Kairo sait de toi, c'est **ton parcours**.
_Avoid_ : utilisateur, moi, profil

**Ton parcours** :
Ce que tu as dit de toi au Réseau : tes écoles, tes employeurs, ta ville, les groupes dont tu fais partie. Rien n'y entre sans toi.
_Avoid_ : profil (le profil candidat est celui des dossiers de candidature)

**Lien** :
Ce qui relie deux points du Réseau (toi, un contact, une personne du carnet, une organisation, un groupe), toujours avec sa preuve.
_Avoid_ : relation, arête, connexion

**Preuve** :
D'où Kairo tient un lien : une note de la Capture (avec sa citation), ta saisie, un import de ton carnet, ton parcours. Un lien sans preuve n'existe pas.
_Avoid_ : source (à l'écran, réservé aux sources d'offres ; le code dit `source_kind`), indice

**Contact direct** :
Un contact que tu connais, d'après une preuve : ce que tu as dit de lui, une rencontre, un échange, ou sa présence dans ton carnet. Un contact sans preuve de ce genre est « connu de ton Réseau », pas direct.
_Avoid_ : ami, connexion de 1er niveau

**Carnet** :
Les personnes importées de ton propre export LinkedIn (Connections.csv) ou de tes contacts (Google, vCard). Elles comptent comme contacts directs, mais ne sont pas des contacts du Réseau tant que tu ne les y ajoutes pas.
_Avoid_ : connexions, import, annuaire

**Chemin** :
Une suite de liens prouvés qui va de toi à une personne liée à l'entreprise cible. Son **degré** est le nombre de personnes sur le chemin : 1er degré = tu connais directement quelqu'un qui y est.
_Avoid_ : parcours (c'est ton parcours), route, intro

**Lien fort / lien faible** :
La chaleur d'un lien entre deux personnes : fort = famille, ami·e proche, camarade de promo ; moyen = collègue, rencontre, échange ; faible = simple connaissance, carnet seul, même employeur sans plus. Un chemin vaut son lien le plus faible.
_Avoid_ : score, proximité

**Affinité** :
Ce qu'une personne de l'entreprise cible partage avec ton parcours, prouvé des deux côtés : même école, même employeur, même ville, même groupe. Une affinité n'est pas un chemin : elle dit à qui écrire quand personne ne fait le pont.
_Avoid_ : point commun deviné, communauté (sauf groupe créé par toi)

**À confirmer** :
Une valeur de ton carnet qui contredit ta saisie (LinkedIn dit QRT, ta fiche dit Jane Street). Elle ne compte dans aucun chemin tant que tu n'as pas tranché ; refusée, elle n'est jamais reproposée.
_Avoid_ : conflit, doublon

### Mon CV (préparation aux entretiens)

**CV** :
Le PDF que la personne a déposé dans Réglages › Profil candidat › Documents ; un seul par compte.
_Avoid_ : résumé, curriculum

**Ligne** :
Un morceau du CV qui se défend seul en entretien : une formation, une expérience, une puce, un projet, une ligne de compétences ou une activité.
_Avoid_ : entrée, item, bloc

**En-tête** :
Le haut du CV (nom, coordonnées, liens personnels) ; il est lu mais n'est pas une Ligne préparée et ne part jamais au modèle.

**Découpage** :
La liste ordonnée des Lignes du CV, proposée par des règles à partir du PDF puis corrigée par la personne.
_Avoid_ : parsing, extraction

**Ligne retirée** :
Une Ligne qui a une Fiche mais n'est plus dans le CV actuel ; elle est gardée tant que la personne ne la supprime pas.

**Fiche** :
Tout ce que la personne sait d'une Ligne, rangé en rubriques : Contexte, Ce que j'ai fait, Résultats, Stack, Liens, Questions probables, Pièges ; chaque fait renvoie à sa Source.
_Avoid_ : carte, note de préparation, formulaire

**Discussion** :
L'échange, au clavier ou à la voix, entre la personne et Kairo sur une Ligne : Kairo pose les questions d'un recruteur, relance sur les chiffres et le rôle exact, et range ce qu'elle dit dans la Fiche.
_Avoid_ : chat, conversation, entretien (un Entretien est un vrai rendez-vous)

**Matériau** :
Ce que la personne verse sur une Ligne sans le dire dans la Discussion : un texte, des notes, le résumé d'un dépôt de code, d'un document ou d'une conversation, envoyé depuis Claude ; une Source au même titre que ce qu'elle dit.
_Avoid_ : pièce jointe, document (un Document est un fichier du compte : CV, relevé)

**Histoire** :
L'ancienne forme de la Fiche (situation, objectif, ce que la personne a fait, résultat) ; ce qui y est écrit se relit dans les rubriques Contexte, Ce que j'ai fait et Résultats.
_Avoid_ : storytelling, pitch

**Chiffre** :
Un nombre de la Ligne et la façon de le défendre ; il vient toujours du CV ou d'une saisie de la personne.

**Notes** :
Ce que la personne sait d'une Ligne et qui n'est pas sur le CV ; une Source au même titre que le CV.

**Source** :
Ce d'où vient un fait : la Ligne du CV, ce que la personne a dit dans la Discussion ou écrit elle-même, un Matériau, ou son profil candidat — avec le passage qui le dit. Une question de Kairo n'est jamais une Source.

**Proposition** :
Ce que l'IA a écrit et que la personne n'a ni repris ni écarté ; elle ne remplace jamais un texte de la personne.
_Avoid_ : suggestion, brouillon IA

**À confirmer** (d'une Proposition) :
L'état d'une Proposition qui avance un fait sans Source vérifiée.

**Piège** :
Une formulation à éviter en entretien et celle à dire à la place.

**À ne pas affirmer** :
Une affirmation que la personne ne doit pas faire sur cette Ligne, même si elle est tentante.

**Préparation** :
Ce que Kairo assemble pour une candidature arrivée à l'étape Entretien : les Lignes les plus utiles pour ce poste, les questions de sa Famille de poste et l'Entraînement.
_Avoid_ : prépa, brief

**Famille de poste** :
Le genre d'entretien qu'appelle une offre : quant, développement logiciel, data, ou autre.

**Entraînement** :
Une question à la fois : la personne répond, puis voit la réponse qu'elle avait préparée.
_Avoid_ : quiz, mock

### Entraînement : répétition espacée

**Espace** (d'entraînement) :
L'un des trois rayons où se range chaque question : *Entretien technique* (questions techniques posées à l'oral : concepts, system design, probas, projets), *Entretien fit* (comportement, motivation, « parle-moi de toi »), *Code* (exercices à coder d'un test en ligne). Une question est dans un seul espace ; une règle la range, la personne peut la déplacer.
_Avoid_ : catégorie, type (réservé au type d'épreuve), rubrique

**Question vue en vrai** :
Une question qu'au moins un candidat dit avoir eue chez une firme, d'après une source publique citée (ou que la firme publie elle-même). Elle vit dans le catalogue public, résumée dans nos mots, avec le lien vers sa plateforme ; jamais une question du test d'un compte.
_Avoid_ : question type, question classique, question inventée

**Passage** :
Une réponse donnée à une question pendant l'entraînement, avec sa Note et un retour court ; le moteur en déduit le Jour de retour. Annuler un passage rend la question telle qu'avant.
_Avoid_ : révision (réservé au Crible), essai (réservé au code lancé dans S'entraîner), tentative

**Note** (d'un passage) :
Raté, Difficile, Bien ou Facile (1 à 4) : à quel point la réponse était juste et appuyée sur le parcours de la personne. Claude la donne dans une séance par le MCP, la personne dans l'app.
_Avoid_ : score, résultat

**Jour de retour** :
Le jour où une question revient, calculé par le moteur à partir de ses passages (plus la réponse est solide, plus il recule).
_Avoid_ : échéance (réservé à l'agenda), deadline, date due

**À revoir** / **Nouvelle** / **Maîtrisée** / **Faible** :
À revoir : son Jour de retour est aujourd'hui ou passé. Nouvelle : jamais passée. Maîtrisée : dernière note Bien ou Facile et une mémoire qui tient trois semaines. Faible : dernière note Raté ou Difficile.

**Séance** :
Une suite de passages menée d'une traite, dans Claude (ou ChatGPT) par le MCP ou dans l'app : la question qui revient d'abord, puis les nouvelles.
_Avoid_ : série, quiz, mock

**Ajout de préparation** :
Ce que la personne (ou Claude pour elle) ajoute à la préparation d'une entreprise pour un tour. Privé ; montré « ajouté par toi » ; « Vérifié » seulement avec une source sur un domaine officiel déjà connu de la fiche, sinon « d'après des retours de candidats ».
_Avoid_ : note de prépa, fiche perso

### Entraînement : le cours de la personne

**Sujet** :
Ce que la personne prépare pour ses entretiens ; il porte le nom d'une compétence des questions, et une question en touche un ou plusieurs. Deux sortes : une **compétence** (RAG, TypeScript, Fit / comportemental, Probabilités) ou un **projet** (Kairo, Biosynex : ce qu'elle en dit en entretien). Ses sujets sont ceux qu'elle a écrits et les compétences de ses questions.
_Avoid_ : thème, matière, chapitre, tag (dans l'interface)

**Cours** (d'un sujet) :
Ce que la personne a écrit, avec ses mots, sur un sujet : ce qu'elle en comprend (pour un projet : ce qu'elle en dit en entretien). Un seul par sujet, modifiable ; c'est contre lui, ses ajouts et son parcours que Claude juge une réponse.
_Avoid_ : fiche (réservé aux fiches de veille et d'entreprise), notes (réservé aux notes d'une question), leçon, résumé

**Ajout au cours** :
Un morceau qui s'ajoute à un cours après coup, avec Claude en séance : ce qu'elle vient de comprendre ou de rater. Il ne réécrit jamais le cours et la synchro du vault n'y touche pas. Dans l'app, il s'affiche fondu dans le cours, sans date (choix de Ben, 30/11) ; quand la personne modifie le cours, les ajouts qu'elle avait sous les yeux y entrent pour de bon (le texte devient le cours, les ajouts sont effacés).
_Avoid_ : note (réservé à la Note d'un passage et aux notes d'une question), commentaire, ajout de préparation (réservé à une entreprise)

**Ligne liée** (d'un sujet) :
Une ligne de Mon CV que la personne relie à un sujet : là où elle s'en est servie. Jamais déduite.
_Avoid_ : preuve, référence

**Entretiens d'un sujet** :
Les entretiens où une question du sujet est tombée.

**Lien de cours** (d'une question) :
Ce qui relie une question à un cours : son sujet et, en option, l'adresse de l'endroit exact où la personne l'a travaillée ailleurs (une note Obsidian au bloc près, une page). Sans lien posé, une question prend le cours d'une de ses compétences.
_Avoid_ : référence, source (réservé aux questions vues en vrai)

**Synchro du vault** :
La copie, à la demande, des notes « Carrière » d'un vault Obsidian vers Kairo : les questions (par leur identifiant de bloc), leur compétence et leur lien de cours, le cours de chaque sujet, et les fiches « prépa entretien » du CV comme sujets de type projet. Toujours du vault vers Kairo, jamais l'inverse ; elle n'écrase jamais un cours retouché dans Kairo depuis la dernière synchro.
_Avoid_ : import (réservé à l'import d'une base locale d'entretiens), sauvegarde

### Mon CV : adapter le CV à une offre

**CV de base** :
Le Découpage actuel de la personne (ses Lignes non retirées) ; toute Adaptation part de lui, jamais d'une Version adaptée.
_Avoid_ : CV principal, CV maître, master CV

**Adaptation** :
Le travail fait sur le CV de base pour UNE offre : Jury, Corrections décidées, Version adaptée et PDF adapté ; une par offre et par compte.
_Avoid_ : tailoring, CV ciblé, version

**Jury** :
Les trois Juges qui lisent le CV de base contre une offre, ou contre les Cibles de la personne, chacun cherchant une raison de rejeter la candidature.
_Avoid_ : relecture, audit, review

**Cibles** :
Ce que la personne vise, tel que son profil le dit : l'intitulé recherché, ses mots-clés, ses entreprises rêve et cible.
_Avoid_ : objectifs, préférences, filtres

**Crible** :
Une passe du Jury sur le CV de base contre les Cibles, sans offre ; ses Corrections gardées ne vont pas dans un PDF mais dans le CV de base, quand la personne confirme.
_Avoid_ : audit, revue, Adaptation (une Adaptation vise une offre)

**Révision** :
La trace d'un Crible appliqué au CV de base : les Lignes avant et après ; elle permet de revenir à l'avant sans écraser ce que la personne a changé depuis.
_Avoid_ : historique, sauvegarde, version

**Juge** :
Un des trois lecteurs du Jury : le Filtre ATS, le Recruteur (dix secondes) ou le Manager technique.
_Avoid_ : lecteur, reviewer, persona

**Objection** :
Ce qu'un Juge reproche à une Ligne pour cette offre : sa Gravité, sa raison en une phrase et une Correction.
_Avoid_ : remarque, critique, feedback

**Gravité** :
Le poids d'une Objection : bloquant, important ou mineur.

**Verdict** :
Ce qu'un Juge dit du CV pour cette offre, en une ligne, d'après sa Gravité la plus haute (« te rejetterait en l'état », « hésiterait », « passerait, à des détails près ») ; jamais un score ni un pourcentage.
_Avoid_ : score ATS, note, match rate

**Conflit** :
Sur une même Ligne, des Corrections de Juges différents qui ne peuvent pas entrer ensemble (deux textes, deux déplacements, un retrait face à autre chose) ; c'est la personne qui tranche, jamais Kairo.
_Avoid_ : désaccord, doublon

**Correction** :
Le geste proposé sur une Ligne : la reformuler, la préciser, la déplacer ou la retirer — jamais ajouter un fait ni une compétence sans Source.
_Avoid_ : suggestion, amélioration, fix

**Décision** :
Ce que la personne fait d'une Correction : la garder, l'écarter ou la modifier ; seule une Correction gardée ou modifiée entre dans la Version adaptée.

**Demande en plus** :
Ce que la personne écrit elle-même pour cette Adaptation (« remonte ReCHor, mets Jan 2028 ») ; l'IA la traduit en Corrections, et sa parole vaut Source.
_Avoid_ : prompt, consigne libre

**Version adaptée** :
Le CV de base auquel on a appliqué les Corrections gardées ou modifiées, pour une offre ou pour le Crible ; ce que montre l'aperçu.
_Avoid_ : CV final, nouveau CV

**PDF adapté** :
Le PDF d'une page de la Version adaptée, à la mise en forme commune à tous les comptes ; rattaché à l'offre, il se joint à la place du CV pour cette candidature.
_Avoid_ : CV généré, export

### Exploitation : l'administration du propriétaire

**Propriétaire** :
Le compte de Ben, désigné par son identifiant : seul à ouvrir l'administration, jamais facturé (son IA passe par son abonnement Claude), jamais bloqué.
_Avoid_ : admin, owner (à l'écran)

**Compte** :
Une personne inscrite sur Kairo : une adresse, une date d'inscription, un abonnement ou aucun.
_Avoid_ : utilisateur, client, user

**État de l'abonnement** :
Ce que Stripe dit de l'abonnement d'un compte : actif, offert, résiliation prévue, paiement échoué, annulé, ou aucun. Seuls actif, offert et paiement échoué (Stripe retente la carte) ouvrent l'accès.

**Mois offerts** :
Des mois d'accès sans paiement donnés par le propriétaire : l'échéance de l'abonnement en cours repoussée d'autant (ses remises restent), ou un abonnement offert qui s'arrête seul à son terme. Jamais un prélèvement que la personne n'a pas choisi.

**Accès suspendu** :
Un compte que le propriétaire a bloqué : il n'entre plus dans l'app et Kairo ne fait plus aucun appel d'IA pour lui ; rien n'est effacé, l'abonnement Stripe n'est pas touché.
_Avoid_ : banni, désactivé, supprimé

**Coût IA** (d'un compte) :
Ce que Kairo paie aux fournisseurs de modèles pour les appels faits pour ce compte, en dollars ; celui du propriétaire est nul.

**Revenu** (d'un compte) :
Sur le mois en cours : la part mensuelle de son abonnement, remise déduite (79 € par an comptent 6,58 € par mois). Depuis l'inscription : ce que Stripe a réellement encaissé.

**Marge** :
Le revenu moins le coût IA, en euros, sur le même horizon (mois en cours ou depuis l'inscription), avant frais Stripe et cotisations.

**MRR** :
La somme des parts mensuelles des abonnements en cours qui paient (un abonnement offert compte zéro).

**Churn du mois** :
Les abonnements terminés depuis le 1er du mois, rapportés à ceux qui étaient en cours le 1er.

**Travail en échec** / **Travail bloqué** :
Un travail d'IA d'un compte abandonné après ses essais / resté en file ou en cours bien au-delà de son délai normal. **Rejouer** le remet en file une fois, comme neuf ; jamais un envoi de candidature.

**Vue lecture seule** :
L'app telle qu'un compte la voit, ouverte par le propriétaire pour trente minutes au plus ; rien ne peut y être écrit, ni par l'écran ni par la base.
_Avoid_ : impersonation, connexion en tant que

**Journal d'administration** :
La trace datée de chaque action du propriétaire sur un compte (mois offerts, accès suspendu ou rendu, vue lecture seule, travail rejoué) ; on n'y efface rien.
