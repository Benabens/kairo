# Échéances et Aujourd'hui — retours de Ben du 28/10

Branche `echeances-auj`. Aucune migration. Captures : `captures/` (1440 et 390, sombre et clair, données de démo).

## Ce qui a changé

**Échéances (page et bloc d'Aujourd'hui)**
- Une échéance **passée** sort de la liste : plus de « en retard de N j », plus de rouge, plus de compteur « en retard ». Passée = sa date est dépassée (le jour même, elle reste jusqu'au soir), ou sa candidature dit qu'elle est derrière elle (`lib/agenda/settled.ts`) : candidature close (refus, sans nouvelles, ignorée) ou offre reçue, ou, pour un test, une étape plus loin (entretien, dernier tour, offre, refus) notée après le dernier test. Rien d'autre n'est déduit. Les échéances sans date restent.
- « Voir les passées (N) », replié, en bas de la page : la plus récente d'abord, avec sa raison quand c'est la candidature qui la clôt. Une passée se coche encore.
- **Plus aucune date limite d'offre** dans Échéances ni dans Aujourd'hui (bloc Échéances, Agenda). Elles restent dans l'Inbox et sur la fiche.
- Les **rappels de préparation** (Entraînement › Préparation, 143), qui vivaient dans « À faire », sont des échéances à leur jour ; ils ouvrent leur plan.
- La copie pour un agent IA et l'export .ics ne portent que ce qui est à venir.

**Aujourd'hui**
- **« À faire » retiré** (relances déduites et « Ajouter une tâche »). Les tâches déjà écrites restent en base (table `todo`, 130) et dans l'export du compte (141) ; plus rien ne les lit ni ne les écrit. Code retiré : `todo-list.tsx`, `use-todos.ts`, `lib/todo.ts`, `lib/todo-db.ts`, les actions serveur et la lecture de page ; la case est devenue `components/ui/check.tsx`.
- Deux colonnes qui empilent chacune leurs cartes **à leur hauteur** (gauche : Meilleures offres, Où j'en suis ; droite : Échéances, Réseau) : plus de carte étirée sur sa voisine. Meilleures offres montre 5 offres.
- Bloc Échéances : « aujourd'hui » en ambre, le reste sans couleur.
- Pastille de la sidebar sur « Aujourd'hui » : elle comptait les relances en retard ; elle compte maintenant les échéances du jour.

**Fiche d'une candidature** : la relance suggérée y reste (« Prochaine action »), jamais en liste ; quand un refus reçu par e-mail attend sa validation, elle devient « valider le refus reçu par e-mail » avec un lien vers le Courrier.

**Courrier (worker)**
- Dates d'un délai (`scraper/mail/dates.py`) : « you have one week to complete », « you'll have 7 days », « tu as une semaine », « vous avez 10 jours », « dans un délai de 5 jours ouvrés », « valid for 72 hours », « within 48h », « sous 72h », nombres en lettres (eight, twelve, vingt…). « You have 2 hours to complete » reste la durée de l'épreuve, jamais un délai. « by end of day Friday » donnait le jour de réception : c'est vendredi.
- Un remerciement après un test n'est pas une invitation (`mail/read.py`) : la phrase citée remercie d'avoir passé / rendu le test, sans inviter à un autre → lu « other », aucune étape ni échéance. Jamais d'après l'objet seul (« Thank you for completing… » peut coiffer l'invitation au test suivant). Le prompt le dit aussi.

## Lu en prod (objets et domaines seulement)

30 messages « test / entretien / offre » de Ben. Ce qui manque encore :
- **La plupart des tests n'ont pas d'échéance parce que le message attend** : domaine non prouvé (AmplifyMe, IMC, Maven, Goldman, HRT), intitulé absent (HackerRank IMC, JPMorgan), autre annonce (Optiver ×4). L'échéance s'écrit quand il valide (`mail_apply` → `mail_effect`) ; la preuve par le domaine (session `mail-domaine`) en débloquera l'essentiel.
- **Un second message plus précis le même jour** (CodeSignal de Susquehanna, avec l'heure) est « noté » sans préciser l'échéance déjà écrite au jour seul : il faudrait une migration.
- **« Thank You from Optiver » (27/10)** : la phrase que le modèle a citée contient des mots d'invitation (« please / invite / link / complete the… », vérifié par expression régulière, sans lire le texte). La règle générale ne peut donc pas le reclasser sans risquer de jeter une vraie invitation au test suivant. Si c'est bien un merci, Ben clique « Annuler » sur cette étape dans la fiche Optiver : l'étape et le « Test en ligne » sans date partent.

## Vérifié

tsc, eslint (0 erreur ; l'avertissement de `public/practice/python-worker.js` est sur main), 1 239 tests app (dont les nouveaux : passées, règle « derrière elle », rappels de préparation), build, ruff, 2 153 tests Python (sans base SQL : aucun SQL touché). Captures Playwright 1440 / 390, deux thèmes, sur la démo (une échéance passée y est ajoutée pour montrer « Voir les passées »).

## À tester par Ben

- Aujourd'hui : plus de « À faire », Meilleures offres à sa hauteur, les blocs alignés en haut.
- Échéances : Millennium, Optiver (22/10) et Infosys ne sont plus dans la liste, mais dans « Voir les passées ». Le test Optiver sans date d'une candidature refusée y est aussi (« Candidature close »).
- Fiche Pinterest : si un refus attend dans le Courrier, la fiche dit « valider le refus reçu par e-mail ».

## Pas fait, exprès

- Le Pipeline (entonnoir, #109) montre toujours la prochaine action de chaque candidature, « Relancer » en rouge quand elle est en retard : hors de ce chantier, à décider avec la session du Pipeline.
- « Test fait » lu dans un e-mail : aujourd'hui le remerciement n'a aucun effet. Cocher le test d'office demanderait une migration (`mail_effect`).
