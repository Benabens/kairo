# Un e-mail de recruteur écrit une étape ET une échéance, et les deux s'annulent ensemble

Un e-mail de recruteur appliqué ajoute une étape à la timeline de la candidature
(`application_event`, source `email`) : c'est l'historique, et la colonne du Pipeline s'en déduit.
Ce qu'il demande de faire et quand (test en ligne à rendre, entretien fixé ou à fixer, offre à
laquelle répondre) va en plus dans la table des échéances de la page Échéances (`echeance`,
migration 160, possédée par la session `agenda`) : source `email`, clé
`email:<empreinte de l'e-mail>`. Aujourd'hui et la page Échéances ne lisent que cette table ;
l'app et la reprise de la 160 n'y écrivent `event:<étape>` que pour une étape saisie par la
personne, jamais pour une étape de source `email` (session agenda, 20/10) : les deux écritures ne
se croisent pas. Annuler l'effet d'un e-mail retire l'étape et son échéance d'un même geste
(`mail_undo` retire aussi une éventuelle `event:<étape>`, par prudence). Conséquence : appliquer
la 160 avant que le premier e-mail soit lu ; un e-mail appliqué avant elle n'a que son étape. La migration 155 passe avant la 160 : elle écrit
l'échéance par SQL dynamique, seulement quand la table existe (contrat convenu avec la session
agenda le 20/10/2026).
