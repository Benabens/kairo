# Une échéance lue dans un message vit sur l'étape de la candidature

Un message de recruteur ne crée pas de ligne d'échéance à part : il ajoute une étape à la timeline
de la candidature (`application_event`, source `email`), et la date qu'il porte est celle de
l'étape — `due_at` pour un test en ligne ou une offre, `occurred_at` pour un entretien fixé. C'est
déjà ce que lisent Aujourd'hui (agenda, « À faire ») et la fiche, et ce qu'une étape saisie à la
main écrit : une seule source, et annuler l'effet d'un message retire l'étape et donc l'échéance.
La page Échéances (session `agenda`, migrations 160-164) lit ces étapes ; elle ne recopie pas la
date ailleurs.
