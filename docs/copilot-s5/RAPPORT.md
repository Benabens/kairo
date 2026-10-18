# Copilote — blocages du test du 17/10 (branche `copilot-s5`)

Source : note du vault « Copilote — test réel Millennium (2026-10-13) », section « Test du 17/10 »
et ligne 28 ; brief de Ben relayé par Cowork le 17/10. Valable pour tous les comptes : rien n'est
écrit pour une personne, une école ou un employeur. Prod lue seulement (relevés et dossiers du
17/10, structure), rien n'y a été écrit.

## P1 — réponses fausses ou manquantes (PR P1, aucune migration)

| # | Constat | Cause (prouvée comment) | Ce qui change |
|---|---|---|---|
| 33 | Bloc Education « Pas de réponse dans ton profil » (Point72, Squarepoint) ; chez QRT, école et diplôme en listes maison sans réponse | Relevés réels du 17/10 (base) : les clés arrivent en `school--1`, `degree--1`… sans `--0`. Le CV déposé d'office (extension 0.4.0, `193fb25`, 13/10), Greenhouse le lit et recrée le bloc ; `fill._EDU_KEY` n'acceptait que `--0` (`c343117`, 09/10). Preuve chiffrée : Point72 perd au 2e relevé exactement ses 4 réponses Education (11 → 7), Squarepoint ses 7 (17 → 10). Boucle : même relevé, rouge en `--1`, vert en `--0`, avec le vrai profil (hors dépôt). Ce n'est donc pas copilot-q / r3. QRT : une liste « école » était écartée d'office (phase 1, 26/09) ; « Current Academic Degree » n'était reconnu par aucune règle | Premier diplôme = le plus petit indice relevé. Liste d'écoles de l'employeur : le nom ou un autre nom déclaré, « Nom (SIGLE) » si les deux parties le sont, jamais une voisine. « Current Academic Degree », « Degree type » : le niveau du diplôme suivi (jamais « highest / obtained ») |
| 34 | « Which QRT campus event did you attend? … which university… » rempli avec l'école | Le mot « university » rattachait la question à l'école | Événement de l'employeur, référent, recommandation : à la personne, avec sa raison (« N/A » rappelé si la question le prévoit) ; ni modèle, ni mémoire du compte ; une réponse retenue n'y vaut que chez cet employeur |
| 35 | Bloc `why_company` (avec « 258 MB ») collé sur « Which quantitative techniques… are you most interested in… » | Banque choisie au mot-clé : « interested in » suffisait. À l'inverse « What makes QRT an attractive choice? » ne recevait rien | Chaque bloc ne sert qu'à la question qui demande la même chose (nom, nom court et sigle de l'employeur lus dans son nom). Sinon, avec un modèle, un texte écrit POUR la question, depuis la banque et les faits du parcours — seulement pour une question qui appelle un texte (jamais un fait : « applied before », préavis, préférence de bureau…), jeté au moindre nombre absent des faits, de la question et de l'offre, « à vérifier », bloque l'envoi automatique. Sans modèle : à la personne (« Aucune réponse de ta banque ne traite cette question : écris-la ici. ») |
| 37 | Sponsorship « Pas de réponse » sur une offre New York / London / Paris | Poste multi-pays : aucune réponse commune du profil | Le lieu qu'elle choisit dans le formulaire répond (sa table, ses pays déclarés), « à vérifier » avec la raison. Avant son choix : « La réponse dépend du lieu que tu choisis… ». Lieux en désaccord : à elle, et une réponse déjà écrite est retirée de la page (`withdrawn`). La question du lieu porte `decides` : l'extension relit le formulaire quand elle y répond (page ou panneau) |

Mesures : scraper 676 tests copilote / apply verts (suite complète 1 612 avant les retouches) ;
app `copilot` 104 et `copilot-client` 44 ; extension 111 unitaires + 66 de bout en bout, banc
des vrais formulaires 100 % (Greenhouse 188 / 188 contrôles justes, Lever 35 / 35, Ashby 18 / 18).
Relue sur deux axes (normes, spec) avant la PR ; tous les écarts relevés sont corrigés et testés.

Limites, dites :
- Ce que Greenhouse préremplit depuis le CV (Degree, End year) est une valeur que la page
  montre déjà : jamais écrasée, elle rejoint le dossier comme la sienne. Si la lecture de
  Greenhouse se trompe, c'est à elle de le voir (le copilote la montre, ne la corrige pas).
- « 258 MB » est dans `apply/answers.md` (bloc `why_company`, banque de Ben, hors dépôt de
  données) : s'il est périmé, c'est ce bloc qu'il faut corriger.
- Un texte rédigé pour la question est un nouvel appel au modèle par question sans bloc (claude-cli
  sur le Mac ; `sdk` pour un compte public, dans son budget).

## Ce que Ben doit tester (après déploiement, worker du Mac à jour, extension 0.4.2 rechargée)
1. Point72 (ou toute offre Greenhouse avec bloc Education) : CV déposé, le bloc se remplit (école,
   diplôme, mois et années) même après que Greenhouse a relu le CV.
2. QRT : école « École Polytechnique Fédérale de Lausanne (EPFL) », diplôme « Bachelor's Degree » ;
   « campus event » laissé à toi avec « N/A » rappelé ; « quantitative techniques… » : un texte
   écrit pour la question (à relire), plus le bloc « pourquoi l'entreprise ».
3. Point72 : coche « Paris » → sponsorship « No » (à vérifier) ; ajoute « London » → la réponse
   s'efface de la page, la raison le dit.

## Gestes Cowork (P1)
Aucune migration. Après fusion : déploiement de l'app ; Railway suit main ; worker du Mac :
mettre à jour le checkout qui le sert (`~/Projects/kairo`, `git pull`) ; extension 0.4.2 à
reconstruire ET recharger.
