# Audit des outils d'adaptation de CV à une offre (26/10/2026, Cowork)

Méthode : pages produit et centres d'aide (WebFetch). Aucune vidéo ni capture vue : la mise en page est déduite de la doc. [V] = lu sur la source, [S] = supposé ou rapporté par un tiers/concurrent.

## Fiches courtes
- **Jobscan** [V] : CV + offre collés → Match Rate en % (cible 75 %, pondéré : compétences techniques > diplôme > intitulé > soft skills). Deux panneaux : diagnostic à gauche (score, compétences manquantes, bascules), CV à droite. Chaque suggestion acceptée/refusée en un clic ; clic sur un mot-clé manquant → saute à la section. « Compare Mode » : original et optimisé côte à côte avec leurs deux scores. Clic sur une compétence en édition → 3 formulations. Admet lui-même le risque de bourrage de mots-clés au-delà de 75 %. https://www.jobscan.co/jobscan-tutorial
- **Teal** [V] : l'offre doit d'abord être dans le tracker ; « Matching Mode » CV / offre côte à côte, mots-clés par type (hard / soft / emphasis) en Manquants / Trouvés, surlignage de l'occurrence dans le CV, « ignorer » un mot-clé (fait monter le score : métrique trichable). Aucune insertion automatique. https://tealhq.helpscoutdocs.com/article/21-using-matching-mode
- **Rezi** [V] : ciblage par mots-clés + agent en chat (« Target my resume »), retour à côté du CV, pas d'accepter/refuser décrit. Contrôle live en 23 points qui pousse la densité de mots-clés. https://www.rezi.ai/rezi-docs/ai-resume-agent
- **Kickresume** [V] : URL ou texte + niveau Conservative / Balanced / Turbo → réécriture (~2 min) en copie, original gardé. Rapport deux panneaux : « What we changed » (chaque changement + sa raison, clic sur un mot-clé = toutes ses occurrences surlignées) et « Things to consider » (lignes à vérifier, compétences à développer, ajouts RETENUS faute de pouvoir les vérifier). Pas d'accepter/refuser par ligne. https://www.kickresume.com/en/resume-tailoring/
- **Enhancv** [V] : offre sauvegardée dans le tracker, score + contrôle ATS en 13 points + checklist qui se met à jour pendant l'édition ; suggestions dans le texte, appliquer/annuler en un clic. https://enhancv.com/features/tailor-resume-to-job-description/
- **Huntr** [V] : depuis une offre du tracker ; réécriture de puce = original à gauche, variantes à droite, chacune expliquée, « Select » ; compétences cochables ; annuler sur plusieurs niveaux ; Job Match en 5 niveaux (Great → Poor) avec listes Couvert / Non couvert. Déconseille d'ajouter des compétences qu'on n'a pas. https://help.huntr.co/en/articles/12834450-building-you-tailored-resume
- **Simplify** [V] : extension, onglet mots-clés trouvés/manquants, réécriture CV / section / puce, version séparée de l'original ; interface de relecture non décrite. Plaintes : invente des expériences [S, via Jobscan]. https://help.simplify.jobs/articles/0515607-auto-tailoring-your-resume-with-copilot
- **Careerflow** [V] : extension sur l'offre → choisir un CV de base → choisir les mots-clés à inclure/exclure → chaque suggestion acceptée / refusée / modifiée. https://help.careerflow.ai/en/articles/13356325-how-to-tailor-a-resume-via-a-browser-extension
- **Resume Worded** [V partiel] : surligne mots-clés et compétences manquants, édition dans l'outil.
- **LinkedIn Premium** [V 2024 / S 2026] : adéquation affichée sur l'offre, réécriture de sections ; pas de score ATS.

## Ce qui marche (à reprendre)
1. Vue scindée : diagnostic d'un côté, CV de l'autre.
2. Décision par suggestion (garder / modifier / écarter), jamais une réécriture globale.
3. Original et proposition côte à côte, avec la raison du changement.
4. Clic sur un élément de la liste → la ligne du CV est surlignée, et inversement.
5. Avant / après comparables.
6. Une version par offre, l'original préservé, rattachée au suivi.
7. Un bac « à confirmer / non vérifiable » pour ce que l'IA n'ose pas inventer (Kickresume, meilleur pattern d'honnêteté).
8. Annuler sur plusieurs niveaux ; liste de contrôle qui se met à jour pendant l'édition.

## Erreurs à éviter
- Un % unique présenté comme « score ATS » : non validé, pousse à chasser le score et au bourrage.
- Un score qu'on gonfle en ignorant des mots-clés.
- Réécriture globale sans diff ni décision par ligne (on relit tout ou rien).
- Inventer des expériences ; ton robotique, puces raides.
- Templates à deux colonnes / trop designés, mal lus par les ATS.

## Ce qu'aucun ne fait (l'avantage de Kairo)
- Aucun ne sépare les points de vue : tous mélangent mots-clés (ATS) et conseils de recruteur dans un seul score ; personne ne simule un manager technique (profondeur, crédibilité des chiffres, compétences sans preuve).
- Aucune objection n'est ancrée sur une ligne citée ; aucune gravité par point.
- Aucun ne montre les conflits entre lecteurs (l'ATS veut un mot-clé, le manager le juge creux) pour laisser trancher.
- Honnêteté : seul Kickresume isole le non-vérifiable.
