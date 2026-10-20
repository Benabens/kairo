# L'échéance, seule source de l'agenda

Avant le 20/10/2026, l'agenda d'Aujourd'hui se déduisait des étapes de la timeline (un test en ligne avec « à faire avant le », un entretien daté dans le futur), des dates limites du catalogue et des rappels du Réseau. Le bilan collé et le suivi des e-mails (session mailsync) produisent des entretiens et des tests qui n'ont pas toujours de candidature, avec une heure, une durée, une plateforme, un jour prévu : la timeline ne sait pas les porter. On a donc créé la table `echeance` (migration 160), seule source des rendez-vous et des choses à rendre, lue à l'identique par la page Échéances et par Aujourd'hui. Une étape datée dans le futur saisie dans la timeline écrit AUSSI son échéance (clé `event:<étape>`, reprise une fois pour l'existant par la 160) : l'étape dit où en est la candidature, l'échéance dit quoi faire et quand. Les dates limites du catalogue et les rappels du Réseau ne sont pas recopiés : ils se lisent là où ils vivent et passent par la même fonction que les échéances.

## Considered Options

- Lire l'agenda dans les deux sources (étapes et échéances) en dédoublonnant à l'affichage : deux vérités pour un même entretien, et un dédoublonnage approximatif dès que les dates diffèrent d'un jour.
- Tout porter dans `application_event` : impossible pour un test sans candidature dans Kairo, et l'étape n'a ni heure, ni durée, ni plateforme.

## Consequences

- Sans la 160 en base, l'app revient à l'ancienne lecture (étapes datées de la timeline) : rien ne disparaît d'Aujourd'hui.
- Annuler une étape datée annule aussi son échéance ; cocher « fait » une échéance ne touche pas la timeline.
