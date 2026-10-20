# Modèles Claude : lequel tourne, et comment un nouveau modèle ne passe plus inaperçu

## Lequel tourne
- Une seule table : `scraper/scoring/models.py`. Elle donne pour chaque modèle son prix (entrée, sortie,
  cache, palier « long prompt »), sa sortie maximale, son minimum cacheable, et `DEFAULT_MODEL` — le
  modèle de la notation, pour Ben (CLI de son abonnement) comme pour les autres comptes (API).
- `KAIRO_LLM_MODEL` (Railway, `scraper/.env`) prime sur `DEFAULT_MODEL` quand il est posé.
- **Changer de modèle ne périme aucune note** (décision de Ben, 08/10/2026). Une note garde la
  version du modèle qui l'a produite — la version dit donc qui a noté — et reste valable tant que ce
  modèle figure dans `NOTES_KEPT_FROM` (aujourd'hui `claude-haiku-4-5`). Seuls une nouvelle offre, un
  profil modifié ou un barème changé déclenchent une notation, faite par le modèle en service. Pour
  tout renoter quand même : `KAIRO_RENOTE_ON_MODEL_CHANGE=1` le temps d'un run (par exemple
  `KAIRO_RENOTE_ON_MODEL_CHANGE=1 uv run python rescore.py --confirm-mass-rescore`).
- **Un modèle absent de la table est refusé** pour tout appel payant : le job attend, le journal du
  worker et `llm_job.last_error` disent « sans prix connu ». Jamais de prix par défaut, jamais de coût
  à zéro : un appel dont on ignore le prix n'entrerait ni dans les quotas ni dans le plafond.
- Chez Anthropic, chaque identifiant est un instantané figé et il n'existe pas d'alias « dernier
  modèle » : sans veille, on reste sur l'ancien indéfiniment. Relevé sourcé des prix et de l'API
  Models : `docs/MODELS-RESEARCH.md` (08/10/2026).

## La veille (service cron Railway `kairo-models-watch`, `scripts/cron/models-watch.sh`, `scraper/models_watch.py`)
Chaque lundi à 05:23 UTC sur Railway (`docs/CRONS.md`), et à la demande
(`railway cron run --service kairo-models-watch --yes`, ou en secours Actions → « Veille des modèles
Claude » → Run workflow) :

1. `GET /v1/models` : la liste des modèles, chacun avec sa **ligne** (`haiku`, `sonnet`, `opus`…) et sa
   date de création.
2. Y a-t-il, dans la ligne de `DEFAULT_MODEL`, un modèle plus récent ?
   - **Non** : rien.
   - **Oui, et son prix est dans la table** : évaluation courte, puis une **PR** « Passer à <modèle>
     (notation) » qui change `DEFAULT_MODEL`, ajoute l'ancien modèle à `NOTES_KEPT_FROM` (ses notes
     restent valables : **la bascule ne renote rien**) et joint le rapport
     (`docs/model-evals/<modèle>.md`). Rien ne bascule tant que la PR n'est pas fusionnée. Pour une
     PR qui périme au contraire les anciennes notes : lancer la veille à la main en cochant « renote ».
   - **Oui, mais sans prix dans la table** : une **issue** « Nouveau modèle <id> : prix à renseigner »,
     et rien d'autre. Une fois le prix ajouté et fusionné, la veille suivante évalue et ouvre la PR.
3. Déjà proposé (issue existante, ou branche `models/<id>` existante, même si la PR a été fermée) : rien
   n'est rouvert.

### L'évaluation courte
- Échantillon **figé** : `scraper/eval/model_sample.json`, 50 annonces publiques du catalogue (sources
  ATS, jamais une offre réservée au propriétaire), réparties sur les trois paliers de note. Seuls des
  faits de l'annonce y figurent : aucune note, aucune donnée de compte.
- Les deux modèles (en service et candidat) notent l'échantillon le même jour, avec le prompt des comptes
  publics et un profil fictif fixe. Le rapport donne : annonces notées, écart moyen, notes à 10 points
  près, accord de palier (≥ 70, 40-69, < 40), les huit plus grands écarts, tokens et coût de chaque côté.
- Elle mesure l'**accord** avec le modèle en service, pas la justesse. Un écart peut être un progrès : la
  décision reste humaine, en lisant le tableau des écarts.
- Coût : quelques centimes au plus (50 annonces par modèle : ≈ 0,004 $ pour Haiku 5.5, plus le
  candidat à son propre prix). Elle ne lit aucune base et n'écrit rien d'autre que le rapport.
- Si le candidat ne note pas tout l'échantillon (panne, réponses incomplètes), le run finit rouge et
  rien n'est proposé : ni PR, ni changement de `DEFAULT_MODEL`.

### Pourquoi une passe hebdomadaire à part et pas une tâche du worker
(GitHub Action jusqu'au 20/10/2026, service cron Railway depuis, faute de minutes GitHub : les raisons
ci-dessous valent pour l'un comme pour l'autre.)
- Elle doit ouvrir une PR ou une issue : une Action a déjà le jeton du dépôt ; le worker Railway
  devrait en recevoir un de plus, avec droit d'écriture.
- Elle n'a besoin ni de la base ni de la clé service-role : seulement de la clé Anthropic.
- Un modèle sort quelques fois par an : une passe par semaine suffit, et un run rouge prévient par e-mail.

## Ce que Ben doit faire une fois
1. Service Railway `kairo-models-watch` (`docs/CRONS.md`) : `ANTHROPIC_API_KEY` (référence à celle de
   `kairo-llm-worker`) et `GH_TOKEN`, un jeton GitHub à grain fin limité au dépôt (Contents, Issues,
   Pull requests en écriture). Sans clé Anthropic la veille sort en erreur chaque lundi —
   volontairement : une veille qui ne tourne pas ne doit pas passer pour « rien de neuf ».
2. Pour le secours manuel seulement : `gh secret set ANTHROPIC_API_KEY`, et GitHub → Settings →
   Actions → General → « Allow GitHub Actions to create and approve pull requests ».

## Quand une PR de bascule arrive
1. Lire le verdict et le tableau des plus grands écarts.
2. Ouverte depuis Railway (jeton à grain fin), la PR lance la CI comme une autre. Ouverte par le
   workflow de secours, non : fermer / rouvrir la PR.
3. Après fusion : retirer ou mettre à jour `KAIRO_LLM_MODEL` sur Railway ; recalculer
   `docs/PRICING-DECISIONS.md`. Aucune note n'est refaite : les anciennes restent, les nouvelles
   viennent du nouveau modèle — les deux cohabitent, et ne sont pas strictement comparables.

## Limites connues
- La veille compare au `DEFAULT_MODEL` du dépôt, pas à ce qui tourne : si `KAIRO_LLM_MODEL` épingle un
  autre modèle sur Railway ou sur le Mac, elle ne le voit pas.
- La veille suit la ligne du modèle par défaut (Haiku). Les modèles envisagés pour le copilote (Sonnet)
  ne sont pas suivis tant qu'aucun code ne les appelle.
- Le prix d'un nouveau modèle se renseigne à la main : l'API Models ne le donne pas.
- Le palier « plus de 100 000 tokens » de Haiku 5.5 est codé avec la lecture la plus prudente (toute la
  requête au tarif haut, cache compté dans le seuil) : la grille publique ne précise pas le décompte.
