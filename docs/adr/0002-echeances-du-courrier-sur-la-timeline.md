# Un e-mail de recruteur écrit une étape ET une échéance, et les deux s'annulent ensemble

Un e-mail de recruteur appliqué ajoute une étape à la timeline de la candidature
(`application_event`, source `email`) : c'est l'historique, et la colonne du Pipeline s'en déduit.
Ce qu'il demande de faire et quand (test en ligne à rendre, entretien fixé ou à fixer, offre à
laquelle répondre) va en plus dans la table des échéances de la page Échéances (`echeance`,
migration 160, possédée par la session `agenda`) : source `email`, clé
`email:<empreinte de l'e-mail>`. Aujourd'hui et la page Échéances ne lisent que cette table ;
l'app n'y écrit `event:<étape>` que pour une étape saisie par la personne. Seule exception : la
reprise de la 160 tire une échéance `event:<étape>` des étapes datées déjà là, y compris celles
qu'un e-mail a posées avant elle. Annuler l'effet d'un e-mail retire l'étape et ses deux
échéances possibles (`email:…`, `event:<étape>`) d'un même geste. La migration 155 passe avant la 160 : elle écrit
l'échéance par SQL dynamique, seulement quand la table existe (contrat convenu avec la session
agenda le 20/10/2026).
