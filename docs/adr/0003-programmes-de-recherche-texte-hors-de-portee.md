# Programmes de recherche : le texte des pages hors de portée des comptes, l'éligibilité dans la lecture

Les programmes de recherche d'été (partie 1 du chantier « Recherche », 26/10/2026) sont lus sur leur page officielle. Une offre de Kairo porte d'habitude le texte de son annonce (`opportunity.description`, lisible par tout compte qui voit l'offre). Ici, la lecture des conditions d'utilisation de 62 sites (`docs/recherche/CONDITIONS.md`) a montré que 30 interdisent d'en republier le contenu et 3 l'accès automatisé. On a donc séparé ce que Kairo LIT de ce qu'il MONTRE : le texte des pages vit dans `research_page` (migration 180, aucun droit pour `anon` ni `authenticated`), lu par `research_programs.py sync` et par la lecture du modèle ; le catalogue porte un résumé écrit par Kairo, des faits (dates, financement) et de courtes citations vérifiées (`requirements.research`), avec le lien de la page. Les 3 sites qui interdisent l'accès automatisé sont éteints au registre.

L'éligibilité d'un programme pour un compte n'a pas de table à elle : elle s'écrit dans la lecture du compte, sous les colonnes de l'éligibilité des annonces (`fit_verdict` ok / a_risque / hors_cible = éligible / à vérifier / non éligible, `fit_gaps` à la forme de `fit.Gap`), par `rerank.py`, parce qu'elle se recalcule exactement quand le classement se recalcule (profil changé, barème changé, page relue) et que la fiche sait déjà afficher ces colonnes.

## Considered Options

- Garder le texte de la page dans `description` comme pour une page carrière : simple, mais republie le contenu de sites qui l'interdisent, à des comptes payants.
- Réserver ces programmes au propriétaire (`owner_only`) : conforme, mais la fonction ne servirait qu'à un compte.
- Une table d'éligibilité par compte : une deuxième lecture par (compte, offre) à tenir alignée sur `opportunity_user`, pour rien de plus.

## Consequences

- Un programme s'affiche sans texte d'annonce : la fiche montre « Le programme » (faits cités) et le lien « Annonce ».
- Une citation reste un extrait de la page : décision de Ben à confirmer pour les 30 sites qui interdisent la reprise.
- `requirements.py` n'analyse ni ne réécrit jamais une ligne `research_program` ; les règles et `deadlines_llm.py` n'écrivent jamais sa date limite (`db.SELF_DATED_KINDS`).
