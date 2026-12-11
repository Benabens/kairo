# Plan — Compétences demandées par les offres + prochaine compétence (08/12/2026)

Brief Cowork (tâche `cl-20261208-191617-426a`), worktree `worktrees/skills-demand`, branche `skills-demand`.
Orchestrateur : cette session. Vocabulaire : `CONTEXT.md` › Leviers (Fiche cible, Rôle visé, Offres du
rôle, Compétence demandée, Compétence acquise, Prochaine compétence).

## Objectif

Pour une Fiche cible (« AI Engineer »), répondre avec les offres réelles de Kairo :
1. ce que demandent les Offres du rôle (compétence · nombre d'offres · lien vers ces offres) ;
2. la Prochaine compétence (la plus demandée qui n'est pas acquise), avec son pourquoi chiffré ;
3. la même lecture par le MCP (`competences_demandees`, Claude et ChatGPT) ;
4. la fiche « AI Engineer 2026 » de Ben, écrite par le MCP de prod, sources réelles.

## Décisions (tranchées, Ben : « gère tout »)

- **Pas d'IA par offre** : l'extraction LLM existante (`requirements`, 012) ne couvre que 2 794 offres
  sur 43 277 et en texte libre. Dictionnaire de compétences normalisées en base (`job_skill` :
  clé, libellé, famille, motif), ~100 entrées, alias dans le motif (« LLMs », « large language
  models » → LLM ; « k8s » → Kubernetes). Clés alignées sur le vocabulaire des questions (python,
  c++, sql, react…) pour relier Mes compétences.
- **Une seule expression** construite depuis le dictionnaire, un groupe par clé : une passe par
  offre. Mesuré en prod (lecture seule, 08/12) : 1 965 offres en 0,82 s (0,4 ms / offre) ;
  rattrapage du catalogue entier ≈ 20 s.
- **Lecture précalculée** `opportunity_skill` (une ligne par offre : mots du titre normalisés,
  compétences, empreinte du dictionnaire) — jamais de scan des descriptions à la demande. Tenue
  à jour par un déclencheur sur `opportunity` (titre / description changés seulement) et rattrapée
  par `opportunity_skill_refresh(limite)` (lignes absentes ou dictionnaire changé), appelée par le
  scan quotidien (`cron.py`). Changer le dictionnaire = nouvelle empreinte = relecture automatique.
- **Règle des Offres du rôle** : mots du rôle ⊆ mots du titre, après la MÊME normalisation des deux
  côtés (minuscules, accents, expressions : « machine learning » → ml, « artificial intelligence »
  / « IA » → ai, « ingénieur » → engineer, pluriel). Années et niveaux (stage, intern, junior,
  senior…) ignorés. Index GIN sur les mots du titre. Offres que le compte voit (même règle que
  `my_opportunity`), encore ouvertes (`expired_at is null`), hors doublons (`duplicate_of is null`).
- **Compétence acquise** : sujet de Mes compétences avec contenu (cours non vide, ajout, ou ligne
  de CV reliée) lu par le dictionnaire (clé + libellé), ou compétence nommée dans une ligne active
  du CV de base. Les deux lus par la même expression que les offres.
- **Prochaine compétence** : plus d'offres d'abord ; à égalité, priorité de la fiche (indispensable >
  utile > en plus) ; puis la clé. Aucune offre du rôle → la première compétence indispensable de la
  fiche non acquise, dite comme telle. Jamais de poids inventé.
- **Sobriété egress** : deux RPC `security definer` qui rendent un agrégat (≤ 30 compétences, ≤ 20
  offres) ; la liste des offres d'une compétence se demande au clic. Taille de réponse mesurée.
- **Sans la migration** : l'app et le MCP lisent « fonction absente » → bloc masqué / message
  « pas encore disponible ». Le code part avant la 242.
- Migration **242** (`242_skill_demand.sql`), additive, rollback, tests SQL. Appliquée par Cowork.

## Étapes et exécutants

| # | Étape | Exécutant | Vérif |
|---|---|---|---|
| 1 | Dictionnaire + mesure en prod (lecture seule) | moi | fait (08/12) |
| 2 | Recherche web « AI Engineer 2026 » | sous-agent Sonnet | fait, relu par moi |
| 3 | Migration 242 + rollback + tests SQL (TDD) | moi | `embedded.sh` + pytest |
| 4 | Lib pure app (phrase du pourquoi, forme du résultat) + tests | moi | `npm test` |
| 5 | UI fiche cible (blocs « Ce que demandent les offres », « Prochaine compétence ») | moi (impeccable, ux-copy) | tsc, eslint, build, Playwright 1440/390 |
| 6 | Outil MCP `competences_demandees` + conformité | moi | `npm run verify` |
| 7 | Étape cron `opportunity_skill_refresh` | moi | pytest |
| 8 | Relecture (mp-code-review), prelaunch | moi + sous-agents | rapport |
| 9 | PR, CI, fusion, déploiement app + MCP (masqués sans 242) | moi | `gh pr checks --watch` |
| 10 | 242 appliquée par Cowork → rattrapage, fiche « AI Engineer 2026 » par le MCP de prod, vérif Chrome | Cowork puis moi | prod |

## Critère de fin

CI verte, PR fusionnée, app + MCP déployés, 242 en prod, catalogue lu, la fiche « AI Engineer
2026 » affiche en prod « Ce que demandent les offres » et « Prochaine compétence » avec des liens
vers les offres, et `competences_demandees` rend la même chose par le MCP.

## État

- 08/12 : plan écrit ; dictionnaire mesuré en prod ; recherche AI Engineer rentrée.
- 08/12 soir : étapes 3 à 7 faites, rien de commité au moment d'écrire.
  - 242 : 21 tests SQL verts, suite SQL complète verte sauf 3 tests du registre des sources
    (`test_registry`, `test_coverage_guard`) déjà rouges sans ce chantier. Deux pièges corrigés :
    une clé étrangère vers `opportunity` aurait fait entrer TOUT le catalogue dans la sauvegarde
    légère (`scripts/backup/scope.sql`) → plus de clé étrangère, déclencheur `opportunity_skill_gone` ;
    la lecture précalculée vit dans `kairo_private` (hors sauvegardes et hors Data API).
    `job_skill` n'est lisible par aucun compte (verrou du paywall), seulement par les fonctions.
  - Egress mesuré sur la base de test (300 offres du rôle, 1 000 au catalogue) : `skill_demand`
    2,9 Ko en 18 ms, `skill_demand_offers` (20 offres) 3,1 Ko en 3 ms.
  - App : lib `demand.ts` (7 tests), lecture serveur par fiche cible, blocs « Prochaine
    compétence » puis « Ce que demandent les offres » (choix : la réponse avant le détail),
    dépliage des offres au clic → `/offres/<id>`. Vérifié en headless 1440 sombre/clair et 390.
  - MCP : `competences_demandees` (4 tests), `npm run verify` vert (742).
  - Cron : `skill_demand.py refresh` (toléré) après l'ingestion.
  - Relecture mp-code-review (2 axes) : `held` rendu en texte par la base mais lu comme booléen
    (« acquise » jamais affichée) → corrigé ; « Go » / « Spark » seuls reconnus (`job_skill_keys`) ;
    la fiche passe AVANT une compétence générique plus citée (Git, Agile), dit dans le pourquoi ;
    « react » = framework, pas le verbe ; fonctions utilitaires fermées ; MCP hors top 30.
    SQL 40 verts (242 + paywall), app 1259, MCP 742, build vert.
  - prelaunch : 0 🔴 (vault « Audit prelaunch - compétences demandées (2026-12-08) ») ; cibles
    tactiles 44 px corrigées.
- 08/12 nuit : PR #241 FUSIONNÉE (main `7aad9405`, CI MCP verte), app déployée par `deploy.sh`
  (production vérifiée), `kairo-mcp` redéployé seul depuis main (SUCCESS). En prod sans la 242 :
  `rpc/skill_demand` → PGRST202 (bloc masqué), `/healthz` 200.
  **Reste** : Cowork applique la 242 → rattrapage `skill_demand.py refresh` → fiche « AI Engineer
  2026 » (rôle « AI Engineer ») par `ajouter_veille` sur le MCP de prod, sources de
  `scratchpad/ai-engineer-2026.json` → vérifier le bloc en prod → état final.
- 09/12 : 242 EN PROD (appliquée par Cowork ; le premier rattrapage avait échoué au délai PostgREST,
  57014 → lots de 300, PR #244). Fiche « AI Engineer » créée par le MCP (id `51021c12…`, 23
  compétences dont 9 indispensables, 7 projets, 7 sources : roadmap.sh, Latent Space, Anthropic,
  Eugene Yan, Hamel Husain, Chip Huyen, offre Applied AI Engineer d'Anthropic ; WJLA et Built In
  écartés, trop faibles). Vérifié en prod par `competences_demandees` (client stdio, session de
  Ben) : 2 169 offres du rôle, prochaine compétence AWS (252 offres, utile dans la fiche),
  « acquise » affichée, offres avec leur id.
  Défaut vu en prod : « API / REST » affichée indispensable alors que la fiche la dit utile (le
  libellé exact « API de LLM (OpenAI, Anthropic…) » se lisait aussi « api »). Correctif :
  **243 `skill_demand_exact`** (un nom exact du dictionnaire ne vise que sa compétence), test
  rouge puis vert, rollback = la fonction de la 242. **243 NON appliquée.**
  Reste après la 243 : relire `competences_demandees` (API / REST « utile »), état final.
  Noté hors chantier : des titres du catalogue portent `&amp;` (entités HTML non décodées à
  l'ingestion).
- 11/12 : **243 EN PROD** (Cowork, 18h ; 242 et 243 inscrites au registre). Vérifié par
  `competences_demandees` (client stdio, session de Ben) sur la fiche « AI Engineer » : 2 196 offres
  du rôle, « API / REST » affichée **utile** comme dans la fiche (corrigé), prochaine compétence
  AWS (258 offres, utile), « API de LLM » indispensable (242), offres de PyTorch listées (167).
  **CHANTIER TERMINÉ.** Vérification visuelle dans Chrome : Ben.
