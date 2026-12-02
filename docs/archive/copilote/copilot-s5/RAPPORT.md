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

## P2 — extension et suivi (PR P2, migration 121)

| # | Constat | Cause | Ce qui change |
|---|---|---|---|
| 29 | Deux extensions (Web Store 0.3.0 pas connectée + 0.4.1 connectée) : l'app disait « Connecter l'extension » | `locate` s'arrêtait à la première qui répondait au ping | Toutes les extensions connues reçoivent le ping (en parallèle) : celle qui est connectée, puis celle qui ne le dit pas (version d'avant), puis la plus récente ; si la meilleure se dit pas connectée, un second tour plus patient (l'autre dormait peut-être). Aucune connectée : « connecte-la », rien n'est créé |
| 28 | 5 envois sur 9 non vus le 13/10 (restés « review ») | Onglet ↔ remplissage, marque du clic et file vivaient dans `chrome.storage.session`, que Chrome VIDE quand l'extension est rechargée ou mise à jour ; et le script de page meurt avec elle | Tout cela dans `storage.local`, effacé au démarrage du navigateur (la marque du clic dès que l'envoi est vu) ; après une mise à jour, les onglets liés reçoivent le nouveau script, qui prend la place du mort — même s'il a laissé les drapeaux d'une version d'avant (e2e) ; la marque du clic suffit pendant une relecture du formulaire (« reading / resolving »), plus seulement en « review ». E2e : mémoire de session vidée formulaire ouvert, puis envoi → « submitted » (rouge avant). Un vrai rechargement n'est pas rejouable dans le Chromium du banc (il y fait disparaître une extension chargée en ligne de commande) |
| 36 | « À reprendre » listait des candidatures déjà envoyées | Statut corrigé à la main, remplissage resté vivant | **Migration 121** : quand la candidature quitte « saved », son remplissage vivant passe `abandoned` — jamais `submitted` (« envoyée » = confirmation vue par le copilote, garde de la 080 et taux par plateforme de la 093 : un statut posé à la main ne le prouve pas ; conséquence : les envois du 13/10 corrigés à la main comptent comme « fermés », pas « envoyés », dans les taux) ; rattrapage des remplissages déjà dans ce cas ; retour arrière `supabase/rollback/121_…_down.sql`. Additive, testée en local (8 tests à deux comptes), **non appliquée** |
| 40 | Perplexity : « Shared URL » d'un exercice, sans explication | Le relevé Ashby ne portait pas le titre de section (il est dans un bloc d'en-tête) ; aucune notion d'exercice | Le titre et la description de section voyagent aussi chez Ashby ; un exercice (nom d'exercice + quelque chose à rendre) est une TÂCHE, jamais remplie : « Exercice demandé par l'employeur (« Perplexity Exercise ») : à faire toi-même, environ 2 min d'après la page. Fais-le, puis colle ici son lien. », badge EXERCICE et « ≈ 2 min » dans le panneau. Durée lue telle que la page l'écrit, et seulement si c'est le TEMPS de l'exercice (« should take about 30 minutes »), jamais une échéance (« within 48 hours ») ni une durée supposée ; aussi une consigne seule (« create a thread… paste its URL »), lue dans la description de section ; une vidéo garde sa propre raison |
| 30 | Web Store resté en 0.3.0 | Geste de Ben | Paquet 0.4.3 prêt (`npm run package`) ; notes de version depuis la 0.3.0 (`extension/store/VERSIONS.md`) ; marche à suivre pour la mise à jour (`store/PUBLIER.md`) ; API Chrome Web Store v2 documentée, **pas branchée** (cinq secrets GitHub que seul Ben peut créer). Aucune autorisation nouvelle depuis la 0.3.0. Textes de confidentialité remis au niveau du code (documents du compte par lien court depuis la 0.4.0 ; onglet ↔ candidature) : `PERMISSIONS.md` et `/legal/extension` |

Mesures : app `copilot-client` 44, `copilot` 105 ; extension 116 unitaires, 156 de bout en bout
et de page, banc 100 % (Greenhouse 188/188, Lever 35/35, Ashby 18/18) ; scraper 466 copilote +
plan, 7 SQL de la 121.

### Gestes Cowork (P2)
1. **Appliquer la migration 121** (après fusion ou avant, elle est additive et rien n'en dépend
   dans le code) : elle ferme aussi, une fois, les remplissages restés vivants sur des
   candidatures déjà envoyées.
2. Déployer l'app (page `/legal/extension` mise à jour, ping des extensions).
3. Extension 0.4.3 à reconstruire ET recharger ; paquet du Web Store : `cd extension && npm run
   package`, à construire APRÈS les fusions (P1, P2 et la PR offers-health, qui touche le
   panneau) puis à remettre à Ben.

### Ce que Ben doit tester (P2)
1. Deux extensions dans le même Chrome : « Candidater avec le copilote » ouvre bien avec la
   connectée.
2. Recharge l'extension pendant qu'un formulaire rempli est ouvert, puis envoie : la
   candidature passe « envoyée ».
3. Perplexity (ou tout exercice) : la tâche s'affiche avec sa durée, rien n'est collé.
4. Passe une candidature en « postulé » à la main : elle sort de « À reprendre ».
5. Web Store : téléverser `release/kairo-copilot-0.4.3-webstore.zip` comme mise à jour ; recoller
   la ligne `storage` de `PERMISSIONS.md` ; décider si l'on branche la publication par l'API.

## P3 — Workday (PR P3, aucune migration)

| # | Constat | Ce qui change |
|---|---|---|
| 31 | NVIDIA (Workday) : panneau « Ouverture du formulaire… » à vie | Une seule table `NOT_FILLED` (Workday) partagée app + extension : la file « À envoyer » dit « pas encore pris en charge, à remplir toi-même » ; le panneau le dit dès l'ouverture, quand l'onglet arrive sur Workday en route (« Postuler » d'un agrégateur) et sur un onglet Workday sans rattachement — avec la connexion à faire par elle, et « une fois envoyée, passe la candidature en « postulé » » (la 121 ferme alors le remplissage). Jamais « Remplir cette page ? » sur Workday. Filet pour tout autre site : une minute d'attente vue par le panneau → il dit quoi faire. Eightfold, SmartRecruiters, Oracle gardent le mode générique |
| 41 | Adaptateur Workday (notes de l'agent) | **Pas écrit** : aucun formulaire Workday à éprouver (tout est derrière un compte par employeur ; le banc n'enregistre rien avec une session) et une autorisation d'hôte nouvelle à décider. Plan détaillé, note par note : `docs/copilot-s5/WORKDAY.md` |

Extension 0.4.4. Tests : extension 118 unitaires, e2e Greenhouse / file / générique verts.

### Décisions de Ben (P3)
- (a) **Bloquante** : autoriser l'enregistrement d'un vrai formulaire Workday avec SA session,
  sans envoi (exception à la règle du banc, comme Ashby le 12/10) ?
- (b) Peut attendre : déclarer l'hôte `*.myworkdayjobs.com` (évite le clic sur l'icône à chaque
  étape ; avertissement à la mise à jour, revue du Web Store).
Avec (a) : l'adaptateur suit `WORKDAY.md`, mesuré au seuil du banc (≥ 95 %) sur trois
formulaires.

### Ce que Ben doit tester (P3)
Dans la file « À envoyer », une offre Workday dit « pas encore pris en charge, à remplir toi-même ».
L'ouvrir avec le copilote : le panneau dit tout de suite « pas encore pris en charge » et
« connecte-toi » ; l'onglet reste ouvert. Une fois envoyée à la main, la passer en « postulé ».
