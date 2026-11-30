# Worker `sdk` — l'IA des comptes non propriétaires (Railway)

> **Depuis le 30/11 (migration 230)** : le worker ne sonde plus sa file, il est réveillé par `LISTEN kairo_jobs` (variable `KAIRO_LISTEN_DB_URL`), filet de 5 min, sommeil de 30 min sur 402 — `docs/WORKERS-REVEIL.md`.

Le worker lit la file `llm_job` (backend `sdk`) et note, pour chaque compte, les meilleures offres
du catalogue avec la clé API Claude. Le compte de Ben n'y passe jamais (Mac, `claude-cli`).
Coûts et quotas : `docs/PRICING-DECISIONS.md`. Règles de routage : `docs/LLM-ROUTING.md`.

## État au 09/10/2026
- **En service** : service `kairo-llm-worker` du projet Railway `kairo`
  (`048a0378-e586-4674-bb07-f25b156f9c88`, EU West), en succès depuis le 07/10 sur main `4f327cd`.
  C'est le seul projet Railway de Kairo : **ne pas en créer un autre** (un doublon créé par erreur
  le 09/10 a été supprimé par Ben). `kairo-apply` vit dans le même projet.
- Journal de démarrage relevé : `worker sdk en continu (toutes les 30 s) · plafond global 50.00 $ / mois ·
  modèle claude-haiku-5-5`.
- Migrations 040 et 041 appliquées. Inscriptions fermées : aucun compte non propriétaire, donc
  aucun job `sdk` à ce jour — le worker tourne à vide.
- Il se redéploie seul quand `scraper/**` change sur main ; une fusion qui ne touche que l'app est
  ignorée (*Watch Paths*).
- Clés posées le 07/10. Changer la clé Claude : `bash scripts/setup-railway-secrets.sh` (Ben,
  saisie masquée).

## Pourquoi Railway et pas GitHub Actions
- **Délai** : une personne qui vient de s'inscrire attend sa première liste notée. Le worker passe
  toutes les 30 secondes ; un cron GitHub passe au mieux toutes les 5 minutes, souvent avec retard.
- **Minutes** : une passe toutes les 10 minutes consommerait ≈ 4 300 minutes par mois ; un dépôt
  privé en a 2 000 gratuites.
- **Lots** : un lot Message Batches met de quelques minutes à quelques heures. Le worker le soumet,
  rend la main, sert les autres comptes et revient le chercher toutes les 2 minutes ; un job
  GitHub resterait bloqué à attendre.
- **Une seule place pour la clé** : Railway. Elle n'est plus un secret du dépôt GitHub, et jamais
  une variable Vercel.
- Coût attendu : un processus Python au repos, ≈ 1 à 3 $ par mois, dans le projet Railway `kairo`,
  où tourne aussi Candidater (`kairo-apply`).

## Ce que fait le worker
1. **Première notation d'un compte** (job `rescore` — le seul type qu'un autre compte peut enfiler —
   à enfiler par `llm_job_enqueue('rescore')` à la fin de l'accueil) : les règles
   du profil classent les offres visibles du compte ; l'IA lit les 40 premières (Gratuit) ou 300
   (Pro, essai), en appels directs — résultat en une à deux minutes.
2. **Chaque jour après 07:00 UTC** : il enfile une notation pour chaque compte actif (Pro ou en essai ;
   gratuit connecté depuis moins de 30 jours) ; le quota du jour va aux offres les mieux classées
   pas encore notées, en Message Batches (moitié prix).
3. **Profil modifié** (même job `rescore`) : les notes faites avec l'ancien profil sont périmées et
   repassent, dans la limite du quota du jour.
4. **Avant chaque appel** : plafond global `KAIRO_SPEND_CAP_USD`, plafond du compte, quota du plan.
   Le budget est décidé par le worker, jamais par ce que le compte a écrit dans le job.
5. Tout autre type de job est refusé pour un compte non propriétaire (notation du scan, échéances,
   dossier : ces scripts lisent le profil de Ben) ; et son `rescore` ne lance jamais
   `rescore.py` mais `account_score.py`, qui lit par `my_opportunity` et écrit par `personal.write`.
5 bis. **Éligibilité de la tête du classement** (13/10, `docs/RANKING.md` § 8) : quand la notation
   d'un compte finit, le worker enfile lui-même un job `requirements` pour ce compte (le compte ne
   peut pas l'enfiler). Il lit les exigences des annonces en tête de SON classement, dans le reste
   de son quota du jour d'extractions (5 en gratuit, 50 en Pro), plafonds de dépense vérifiés
   avant l'appel, avec le profil que le compte a déclaré dans l'app. Puis il enfile le recalcul de
   son classement. Interrupteur : variable `KAIRO_ELIGIBILITY_TOP` du service (taille de la tête,
   défaut 50 ; 0 = chaîne coupée, aucun appel de ce type).
5 ter. **Recalcul du classement** (job `rerank`, backend `none`, migration 100) : aucune IA, donc ni
   routage, ni quota, ni plafond. Le worker le prend pour TOUS les comptes, propriétaire compris,
   avant les jobs d'IA : un changement de profil dans l'app se voit en quelques secondes.
5 quater. **Capture du Réseau** (job `capture_extract`, migration 115, `docs/LLM-ROUTING.md`) : la
   note qu'une personne attend DEVANT SON ÉCRAN parce que Gemini n'a pas répondu (propriétaire), ou
   parce que son compte n'a pas Gemini (tous les autres). Elle a sa voie rapide : un fil à part
   regarde la file toutes les 2 s, pour qu'une longue passe de notation ne la fasse pas patienter.
   Un appel, dans le processus (`capture_extract.py`), 45 s au plus, avec son propre slot du
   limiteur (il ne fait pas la queue derrière une passe de notation). Avant l'appel : interrupteur
   `KAIRO_CAPTURE_PUBLIC` (absent = ouvert ; `0` = plus aucune lecture pour les comptes publics,
   l'écran dit de compléter à la main), plafond global, plafond du compte, quota du plan
   (`capture_extractions_per_month` : 30 en gratuit, 300 en Pro — défaut du 13/10, à confirmer
   par Ben). Refus, panne ou note de plus de 3 minutes : le job est fermé avec sa raison, jamais
   « retenté plus tard ». Toutes les 5 minutes, `capture_job_purge` efface les notes restées en
   file plus de 10 minutes. D'une panne, le journal et `last_error` ne gardent que le type et le
   statut, jamais le message (il peut citer la réponse du modèle). L'appel est compté (`llm_usage`, kind `capture_extract`).
   **Le compte du propriétaire** passe par son abonnement : LaunchAgent
   `scraper/com.ben.kairo-capture-worker.plist` sur son Mac (`llm_worker.py --backend claude-cli
   --captures`, en continu, ce type de job seulement). Installation : en tête du fichier. Mac
   endormi : passé une minute l'écran le dit et propose de relancer la lecture.
5 quinquies. **Bilan des Échéances** (job `agenda_extract`, migration 161, `docs/LLM-ROUTING.md`
   § Bilan) : même voie rapide, mêmes règles que la Capture (`FAST_LANES`) ; le modèle cite, l'app
   date et rattache. Interrupteur `KAIRO_AGENDA_PUBLIC`, quota `agenda_extractions_per_month`.
5 sexies. **Jury de « Mon CV » adapté à une offre** (job `cv_jury`, migration 179,
   `docs/LLM-ROUTING.md` § « Mon CV » adapté) : servi par la même voie rapide (une Adaptation par
   passage) et par la passe ordinaire (cinq) ; trois Juges en même temps, une passe = 1 du quota
   `cv_sheets_per_month`. Interrupteur `KAIRO_CV_PUBLIC` (le même que les fiches).
6. Redéploiement ou arrêt : la passe en cours est interrompue, son job remis en file aussitôt ; un
   job resté « running » plus de 20 minutes (worker tué net) est remis en file, balayage toutes les
   10 minutes. Un lot déjà soumis est repris, pas repayé, et pèse dans le plafond global dès sa
   soumission. Tout appel payé est journalisé, même si la passe casse ensuite.

## Mise en place (FAITE le 07/10 — pour mémoire, ou pour reconstruire le service)
Le service existe : ne rien recréer. Ces étapes ne servent que s'il faut le refaire, **dans le
projet `kairo` existant**, jamais dans un nouveau projet.
Préalables (remplis) : chantier 1 fusionné et ses migrations 030 → 036 appliquées ; migrations
**040** et **041** appliquées par Cowork.

1. Railway → projet `kairo` (celui qui existe) → **New** → **GitHub Repo** → `Benabens/kairo`.
   Nommer le service `kairo-llm-worker`.
2. **Settings → Source** : *Root Directory* = `scraper` ; *Watch Paths* = `scraper/**` (un changement
   de l'app ne redéploie pas le worker).
3. **Settings → Networking** : ne générer aucun domaine (le worker n'écoute rien).
4. **Settings → Deploy** : *Restart Policy* = On Failure ; une seule réplique.
5. **Variables** (Ben les colle lui-même) :

| Variable | Valeur |
|---|---|
| `RAILWAY_DOCKERFILE_PATH` | `Dockerfile.worker` (si le build ne le trouve pas : `scraper/Dockerfile.worker`) |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `20` |
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | clé service-role (jamais ailleurs que Railway et les secrets GitHub) |
| `ANTHROPIC_API_KEY` | clé API Claude — sans elle le worker démarre et reste inactif |
| `ALLOWED_EMAIL` | adresse du propriétaire (sans elle le worker refuse de tourner) |
| `KAIRO_SPEND_CAP_USD` | plafond mensuel tous comptes, par exemple `50` |

6. Console Anthropic → **Limits** : poser la même limite de dépense mensuelle sur l'espace de travail
   de cette clé. C'est le garde-fou qui tient même si le code se trompe.
7. Déployer. Le journal doit afficher :
   `▸ worker sdk en continu (toutes les 30 s) · plafond global 50.00 $ / mois · modèle claude-haiku-5-5`.

## Vérifier, surveiller, arrêter
- Journal Railway : une ligne par job (`▶` lancé, `✓` terminé, `·` en attente, `‼` plafond global).
- Dépense du mois : `select public.llm_spend_usd(date_trunc('month', now()))` (éditeur SQL Supabase).
- Tout couper sans redéployer : `KAIRO_SPEND_CAP_USD=0` — plus aucun appel payant, les jobs attendent.
- Modèle : celui de `scraper/scoring/models.py` (`DEFAULT_MODEL`, aujourd'hui `claude-haiku-5-5`), sauf
  `KAIRO_LLM_MODEL`. Un modèle absent de cette table est refusé : les jobs attendent et le journal
  dit « sans prix connu ». Changer de modèle ne périme aucune note : seules les
  nouvelles notes viennent du nouveau modèle. Suivi des nouveaux modèles : `docs/MODELS.md`.

## Limites connues
- L'image n'a jamais été construite sur le Mac (pas de Docker) : c'est Railway qui la construit
  (réussi le 07/10).
- « Compte gratuit actif » se lit sur la dernière connexion (`last_sign_in_at`), qui ne bouge pas tant
  qu'une session reste ouverte : un compte gratuit jamais déconnecté cesse d'être noté après 30 jours.
  Remède propre : une date de dernière visite écrite par l'app.
- La présélection lit en Python les offres des 60 derniers jours pour chaque compte (une vingtaine
  de requêtes) : correct jusqu'à quelques centaines de comptes par jour, à passer en SQL ensuite.
- Un worker tué net (SIGKILL, mémoire) n'enregistre pas le coût des appels de la passe en cours (au
  plus une première notation, ≈ 0,18 $) ; la console Anthropic reste la mesure de référence.
- Les offres écartées par les règles du profil d'un compte ne sont pas écrites comme « écartées » :
  elles restent « non notées » pour lui (une ligne par offre écartée et par compte remplirait la
  base gratuite).
- Échéances et exigences sont des faits de l'annonce, partagés par tous les comptes
  (`docs/TENANCY.md` § 9) : aujourd'hui seul le Mac de Ben les extrait. Qui les extrait pour le
  catalogue public, et sur quel budget, reste à décider.
- L'éligibilité (`fit_*`) des autres comptes n'est pas calculée : `fit.py` tient pour acquis ce qu'un
  profil ne dit pas (droit au travail, compétences), il conclurait à tort.
