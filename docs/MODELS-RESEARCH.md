# Modèles Claude : identifiants, prix, API Models (relevé du 2026-10-08)

Relevé fait le **2026-10-08** sur les sources primaires d'Anthropic (documentation `platform.claude.com`, plus `claude.com/pricing` et la page d'annonce). Rien ne vient de la mémoire ni d'articles tiers. Chaque affirmation porte son URL ; toutes ont été lues le 2026-10-08.

Méthode et limite : les pages ont été lues par WebFetch. La plupart sont revenues en Markdown brut (citations exactes). Quatre sont revenues **résumées** par l'outil et non en texte intégral : `prompt-caching`, `structured-outputs`, `claude.com/pricing`, la page d'annonce `anthropic.com/claude-haiku-5-5`. Pour celles-là, les chiffres sont fiables (ils recoupent les pages lues en brut) mais les « citations » sont à considérer comme rapportées par l'outil, pas vérifiées caractère par caractère.

Abréviations d'URL utilisées plus bas :

- `[OVERVIEW]` https://platform.claude.com/docs/en/models/overview (l'ancienne URL `/docs/en/about-claude/models/overview` y mène)
- `[PRICING]` https://platform.claude.com/docs/en/about-claude/pricing
- `[IDS]` https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions
- `[DEPREC]` https://platform.claude.com/docs/en/about-claude/model-deprecations
- `[H55]` https://platform.claude.com/docs/en/models/haiku-5-5/overview
- `[H55-MIG]` https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide
- `[H55-NEW]` https://platform.claude.com/docs/en/models/haiku-5-5/whats-new-haiku-5-5
- `[H55-PROMPT]` https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5
- `[H45]` https://platform.claude.com/docs/en/models/haiku-4-5/overview
- `[LIST]` https://platform.claude.com/docs/en/api/models/list
- `[GET]` https://platform.claude.com/docs/en/api/models/retrieve
- `[CACHE]` https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- `[BATCH]` https://platform.claude.com/docs/en/build-with-claude/batch-processing
- `[SO]` https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- `[THINK]` https://platform.claude.com/docs/en/build-with-claude/thinking
- `[EFFORT]` https://platform.claude.com/docs/en/build-with-claude/effort
- `[CTX]` https://platform.claude.com/docs/en/build-with-claude/context-windows

---

## 1. Modèles courants et identifiants

Les quatre identifiants attendus sont **confirmés**. Source : `[OVERVIEW]`, tableau « Compare models », lu le 2026-10-08.

| Modèle | ID API Claude | Fenêtre de contexte | Sortie max | Thinking | Effort par défaut | Retrait (au plus tôt) |
|---|---|---|---|---|---|---|
| Claude Fable 5.1 | `claude-fable-5-1` | 1M tokens | 128K tokens | Adaptive (always on) | `high` | 1er septembre 2027 |
| Claude Opus 5.5 | `claude-opus-5-5` | 1M tokens | 128K tokens | Adaptive (always on) | `medium` | 22 septembre 2027 |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | 1M tokens | 128K tokens | Adaptive | `high` | 28 septembre 2027 |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 1M tokens | 128K tokens | Adaptive | `medium` | 7 octobre 2027 |

Citation `[OVERVIEW]` : « Claude API ID | `claude-fable-5-1` | `claude-opus-5-5` | `claude-sonnet-5-5` | `claude-haiku-5-5` », « Context window | 1M tokens » (les quatre), « Max output | 128K tokens » (les quatre).

Précisions :

- Haiku 5.5 est sorti la veille du relevé. `[H55]` : « **Latest.** Released October 7, 2026. »
- La sortie max de 128K est la limite synchrone. `[OVERVIEW]` : « Max output: Synchronous Messages API limit. On the Message Batches API, [...] Claude Haiku 5.5 [...] support up to 300k output tokens with the output-300k-2026-03-24 beta header. »
- Il existe aussi Claude Mythos 5.1 (`claude-mythos-5-1`, disponibilité limitée) dans les tableaux de prix et de dépréciation, hors du tableau comparatif. `[PRICING]`, `[DEPREC]`.
- Modèles « legacy » encore disponibles selon `[OVERVIEW]` : Fable 5, Opus 5, Opus 4.8, Opus 4.7, Opus 4.6, Opus 4.5, Sonnet 5, Sonnet 4.6, **Haiku 4.5**.
- **Claude Haiku 4.5** : l'ID canonique est **daté**, `claude-haiku-4-5-20251001` ; `claude-haiku-4-5` n'est qu'un alias. Contexte 200K, sortie max 64K. `[H45]` : « Model ID: `claude-haiku-4-5-20251001` », « Context window: 200K tokens · Max output: 64K tokens », « `claude-haiku-4-5` is a convenience alias that resolves to the pinned snapshot `claude-haiku-4-5-20251001`. »
- **Nouveau tokenizer** : à texte égal, Haiku 5.5 compte environ 30 % de tokens de plus que Haiku 4.5. `[H55]` : « the same text counts as approximately 30% more tokens than on Claude Haiku 4.5 ». À intégrer dans toute comparaison de coût.

---

## 2. Prix (USD par million de tokens)

### 2.1 Prix standard

Source : `[PRICING]`, tableau « Model pricing », lu le 2026-10-08.

| Modèle | Entrée | Écriture cache 5 min | Écriture cache 1 h | Lecture cache | Sortie |
|---|---|---|---|---|---|
| Claude Fable 5.1 | 10 | 12,50 | 20 | 0,25 | 50 |
| Claude Opus 5.5 | 4 | 5 | 8 | 0,20 | 20 |
| Claude Sonnet 5.5 | 2 | 2,50 | 4 | 0,10 | 10 |
| Claude Haiku 5.5, prompt ≤ 100 000 tokens | 0,10 | 0,125 | 0,20 | 0,01 | 0,50 |
| Claude Haiku 5.5, prompt > 100 000 tokens | 0,50 | 0,625 | 1 | 0,05 | 2,50 |
| Claude Haiku 4.5 | 1 | 1,25 | 2 | 0,10 | 5 |

Citations `[PRICING]` :

- « Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok »
- « Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok »
- « Claude Haiku 4.5 | $1 / MTok | $1.25 / MTok | $2 / MTok | $0.10 / MTok | $5 / MTok »

Les multiplicateurs de lecture de cache ne sont **pas uniformes** : 0,1x par défaut, mais 0,025x sur Fable 5.1 et 0,05x sur Opus 5.5 / Sonnet 5.5. `[PRICING]` : « Cache hits and refreshes on Claude Fable 5.1 and Claude Mythos 5.1 are priced at 0.025x the base input price. » ; « Cache hits and refreshes on Claude Opus 5.5 and Claude Sonnet 5.5 are priced at 0.05x the base input price. » ; « All other models use the standard 0.1x multiplier. » Écritures : 1,25x (5 min) et 2x (1 h) pour tous.

Recoupement : `claude.com/pricing` (https://claude.com/pricing, lu le 2026-10-08, page résumée par l'outil) donne les mêmes valeurs pour entrée / sortie / écriture / lecture des cinq modèles.

### 2.2 Batch API

Source : `[PRICING]`, tableau « Batch processing », lu le 2026-10-08. « The Batch API allows asynchronous processing of large volumes of requests with a 50% discount on both input and output tokens. »

| Modèle | Entrée batch | Sortie batch |
|---|---|---|
| Claude Fable 5.1 | 5 | 25 |
| Claude Opus 5.5 | 2 | 10 |
| Claude Sonnet 5.5 | 1 | 5 |
| Claude Haiku 5.5, prompt ≤ 100 000 tokens | 0,05 | 0,25 |
| Claude Haiku 5.5, prompt > 100 000 tokens | 0,25 | 1,25 |
| Claude Haiku 4.5 | 0,50 | 2,50 |

### 2.3 Le palier « long prompt » de Haiku 5.5

Ce qui est écrit :

- **Le palier existe et il est propre à Haiku 5.5.** `[PRICING]`, section « Long context pricing » : « Claude 4.6 and later models (except Claude Haiku 5.5) [...] include the full 1M token context window at standard pricing. » puis « Claude Haiku 5.5 is priced by prompt length: a prompt of over 100,000 tokens pays higher prices. »
- **Seuil exact** : « up to 100,000 tokens » contre « over 100,000 tokens ». Donc 100 000 tokens pile reste au tarif bas ; le tarif haut commence à 100 001. `[PRICING]`, `[H55]`.
- **Le tarif haut est exactement 5x le tarif bas sur toutes les lignes** (entrée, sortie, écritures et lecture de cache, batch).
- **La sortie aussi change de prix** selon la longueur du *prompt* : `[H55]` : « Output | $0.50 / MTok for prompts up to 100,000 tokens; $2.50 / MTok for prompts over 100,000 tokens ».
- **La remise batch se cumule avec le palier** : le tableau batch publie les deux paliers (0,05 / 0,25 et 0,25 / 1,25), soit 50 % de chaque. `[PRICING]`, `[BATCH]`.
- **Les multiplicateurs de cache se cumulent avec le palier** : le tableau publie 0,625 / 1 / 0,05 au palier haut, soit 1,25x / 2x / 0,1x de 0,50. `[PRICING]`.
- **Batch et cache se cumulent entre eux** : `[PRICING]` : « These multipliers stack with other pricing modifiers, including the Batch API discount and data residency. » ; `[BATCH]` : « The pricing discounts from prompt caching and Message Batches can stack ».
- La page d'annonce (https://www.anthropic.com/claude-haiku-5-5, résumée par l'outil) rapporte : « Haiku 5.5 is especially good value when used for tasks with prompts up to 100,000 tokens, which make up around 90% of requests. »

Ce qui **n'est pas écrit** (voir « Non vérifié ») :

- comment la longueur du prompt est comptée pour le seuil, et en particulier si les tokens `cache_read_input_tokens` et `cache_creation_input_tokens` y entrent ;
- si, au-delà du seuil, **toute** la requête passe au tarif haut ou seulement l'excédent. La formulation « a prompt of over 100,000 tokens pays higher prices » et le libellé des lignes (« for prompts over 100,000 tokens ») décrivent un tarif attaché au prompt entier et non une tranche marginale, et le fait que le prix de **sortie** change aussi va dans ce sens, mais aucune phrase ne le dit explicitement.

Élément voisin, à ne pas prendre pour une réponse : `[CACHE]` définit le total d'entrée d'une requête comme `total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`, et `[CTX]` précise que ces trois compteurs « all three count toward the window ». C'est dit pour la fenêtre de contexte et les limites de débit, **pas** pour le seuil tarifaire. Hypothèse prudente pour un calcul de coût : compter les trois.

---

## 3. Politique d'identifiants

- **Pas d'alias `-latest`.** Aucune des pages lues (`[OVERVIEW]`, `[IDS]`, `[H55]`, `[H55-MIG]`, `[H45]`) ne mentionne d'alias `-latest` ; la chaîne « latest » n'y apparaît que comme étiquette de statut (« Active (latest) »). C'est une absence constatée, pas une phrase « il n'y a pas d'alias -latest ».
- **Les ID sont des instantanés figés, y compris les ID sans date.** `[IDS]` : « Each Claude model ID identifies a pinned version of the model. » ; « A common misconception is that dateless model IDs such as `claude-sonnet-4-6` behave as evergreen pointers that route to the latest or best-performing version. That is not the case. » ; « Anthropic does not update the weights or configuration of an existing model ID. When an updated version is available, it ships under a new model ID. »
- **Format depuis la génération 4.6** : `claude-{name}-{major}[-{minor}]`, sans date. Avant : `claude-{name}-{major}-{minor}-{YYYYMMDD}`. `[IDS]`.
- **Les seuls alias sont ceux des modèles d'avant 4.6**, et ils pointent vers l'instantané daté du même numéro mineur, jamais vers un modèle plus récent. `[IDS]` : « An alias such as `claude-sonnet-4-5` is a convenience pointer that resolves to the most recent dated snapshot for that minor version. A 4.6-generation ID such as `claude-sonnet-4-6` is not an alias. It is the snapshot. »
- **`claude-haiku-5-5` n'a pas d'alias.** `[H55-MIG]` : « `claude-haiku-5-5` is a fixed model ID with no date suffix and no separate alias. » La ligne « Claude API alias » de `[OVERVIEW]` répète simplement l'ID.
- Conséquence : rien ne route automatiquement vers « le dernier Haiku ». Suivre la ligne se fait par l'API Models (section 4).
- Réserve : l'infrastructure de service peut changer sous un ID figé. `[IDS]` : « infrastructure updates produce minor differences in observable behavior even when the model ID and weights have not changed ».

### Haiku 4.5 : dépréciation

- **Aucune dépréciation annoncée à la date du relevé.** `[DEPREC]`, tableau « Model status » : « claude-haiku-4-5-20251001 | Active | N/A | Not sooner than October 15, 2026 ». L'historique des dépréciations ne contient aucune entrée Haiku 4.5.
- `[H45]` le classe « **Legacy.** Released October 15, 2025. », statut « Active (legacy) », et recommande la migration : « you should consider migrating to Claude Haiku 5.5 ».
- **Attention au plancher** : « Not sooner than October 15, 2026 » tombe 7 jours après ce relevé. C'est un engagement minimal, pas une date de retrait. Le préavis documenté est d'au moins 60 jours : `[DEPREC]` : « providing at least 60 days' notice before model retirement for publicly released models ». Déduction (non écrite telle quelle) : sans annonce au 2026-10-08, un retrait ne peut pas intervenir avant début décembre 2026 au plus tôt.
- Précédent utile sur le même relevé : Sonnet 4.5 a été déprécié le 30 septembre 2026 pour un retrait le 30 novembre 2026. `[DEPREC]`.

---

## 4. API Models

### 4.1 `GET /v1/models`

Source : `[LIST]`, lu le 2026-10-08. « List available models. The Models API response can be used to determine which models are available for use in the API. More recently released models are listed first. »

Paramètres de requête :

- `after_id` (optional string) : curseur, renvoie la page juste après cet objet.
- `before_id` (optional string) : curseur, renvoie la page juste avant.
- `limit` (optional number) : « Defaults to `20`. Ranges from `1` to `1000`. »

En-têtes : la référence ne liste que des en-têtes **optionnels**, `anthropic-workspace-id` et `anthropic-beta` (ce dernier déprécié sur cette méthode). L'exemple officiel envoie `anthropic-version: 2023-06-01` et `X-Api-Key: $ANTHROPIC_API_KEY`. La page ne qualifie pas explicitement ces deux-là de « required ».

Réponse : `data` (tableau de `ModelInfo`), `first_id` (string ou null), `has_more` (boolean), `last_id` (string ou null).

### 4.2 `GET /v1/models/{model_id}`

Source : `[GET]`, lu le 2026-10-08. « Get a specific model. The Models API response can be used to determine information about a specific model or resolve a model alias to a model ID. » Le paramètre de chemin `model_id` est « Model identifier or alias. » Mêmes en-têtes ; la réponse est un objet `ModelInfo` seul.

### 4.3 Champs de `ModelInfo`

Identiques sur `[LIST]` et `[GET]` :

| Champ | Type | Description citée |
|---|---|---|
| `type` | `"model"` | « For Models, this is always `"model"`. » |
| `id` | string | « Unique model identifier. » |
| `display_name` | string | « A human-readable name for the model. » |
| `created_at` | string (RFC 3339) | « the time at which the model was released. May be set to an epoch value if the release date is unknown. » |
| `line` | `ModelLine` ou null | voir plus bas |
| `max_input_tokens` | number ou null | « Maximum input context window size in tokens for this model. » |
| `max_tokens` | number ou null | « Maximum value for the `max_tokens` parameter when using this model. » |
| `capabilities` | objet ou null | « Keys are always present for all known capabilities. » |

Sous-champs de `capabilities` listés par la référence, chacun avec `supported: boolean` : `batch`, `citations`, `code_execution`, `context_management` (+ `clear_thinking_20251015`, `clear_tool_uses_20250919`, `compact_20260112`), `effort` (+ `low`, `medium`, `high`, `xhigh`, `max`), `image_input`, `pdf_input`, `structured_outputs`, `thinking` (+ `types.adaptive`, `types.enabled`).

**Le champ `line` existe, sous ce nom exact.** `[LIST]` / `[GET]` : « `line: ModelLine or null` — The model line this model belongs to, such as `opus` for both Claude Opus 4.5 and Claude Opus 4.6. More lines may be added. `null` when the model belongs to no line; do not infer a line from the `id`. » Valeurs listées : `"haiku"`, `"sonnet"`, `"opus"`, `"fable"`, `"mythos"`. `[OVERVIEW]` ajoute : « Read `line` instead of inferring it from the model's `id`. Anthropic might add more lines, so don't treat the set of values as fixed. »

Écarts relevés entre les pages :

- `[OVERVIEW]` décrit `capabilities.thinking.types.disabled` et `capabilities.server_tools` (`web_search`, `code_execution`), et `[THINK]` renvoie à `capabilities.thinking.types.disabled.supported`. La référence `[LIST]` / `[GET]` ne liste **ni l'un ni l'autre** (seulement `types.adaptive` et `types.enabled`). Le schéma de référence semble en retard sur le guide ; à vérifier sur une vraie réponse.
- L'exemple JSON de la référence est un gabarit, pas une vraie réponse : il montre `"id": "claude-opus-5"` avec `"line": "haiku"`, `"max_input_tokens": 0`, `"max_tokens": 0`. Ne pas s'en servir comme donnée.

### 4.4 Trouver « le plus récent modèle de la ligne Haiku »

Procédure qui découle des champs documentés : appeler `GET /v1/models` (avec `limit` jusqu'à 1000, sinon paginer avec `after_id` = `last_id` tant que `has_more`), garder les entrées dont `line == "haiku"`, puis prendre le `created_at` le plus grand. L'ordre de la liste (« More recently released models are listed first ») donne le même résultat en prenant la première entrée `haiku`, mais trier sur `created_at` est plus robuste. Ne pas déduire la ligne de l'`id` (consigne explicite).

Précautions : `created_at` peut valoir une date « epoch » si la date de sortie est inconnue (écarter ces entrées) ; `line` peut être `null` ; la liste est celle des modèles disponibles pour la clé / l'espace de travail utilisé.

---

## 5. Longueur minimale cacheable

Source : `[CACHE]`, section sur les limites du cache, lu le 2026-10-08 (page résumée par l'outil ; chiffres rapportés tels quels).

| Minimum | Modèles |
|---|---|
| 512 tokens | Fable 5.1, Mythos 5.1, **Opus 5.5**, Opus 5, **Sonnet 5.5**, Fable 5, Mythos 5, **Haiku 5.5** |
| 1 024 tokens | Opus 4.8, Sonnet 5, Sonnet 4.6, Sonnet 4.5 (déprécié) |
| 2 048 tokens | Mythos Preview, Opus 4.7 |
| 4 096 tokens | Opus 4.6, Opus 4.5, **Haiku 4.5** |

Les quatre modèles courants sont donc à **512 tokens**, contre 4 096 pour Haiku 4.5. En dessous du minimum, pas d'erreur : « Any requests to cache fewer than this number of tokens will be processed without caching, and no error is returned. » On le détecte quand `cache_creation_input_tokens` et `cache_read_input_tokens` valent tous deux 0.

À noter : ces minimums sont comptés avec le tokenizer du modèle, et Haiku 5.5 compte environ 30 % de tokens de plus à texte égal (section 1).

---

## 6. Haiku 5.5 : sorties structurées, batch, forme de la requête

**Sorties structurées : oui.** `[SO]` liste `claude-haiku-5-5` et `claude-haiku-4-5-20251001` parmi les modèles pris en charge. Forme : `output_config.format` avec `{"type": "json_schema", "schema": {...}}`. L'ancien paramètre `output_format` est déprécié et exige l'en-tête bêta `structured-outputs-2025-11-13`, sinon 400. Limites à gérer : avec `stop_reason: "max_tokens"` la sortie peut être incomplète et ne pas respecter le schéma ; `stop_reason: "refusal"` prime sur le schéma. (Page résumée par l'outil.) `[H55-MIG]` confirme l'usage : « use structured outputs, or tools with enum fields for classification ».

**Message Batches API : oui.** `[BATCH]` : « All active models support the Message Batches API. » ; Haiku 5.5 est « Active » dans `[DEPREC]` et a ses lignes de prix batch. Limites : « A Message Batch is limited to either 100,000 Message requests or 256 MB in size », résultats disponibles 29 jours, expiration à 24 h. Paramètres refusés en batch : `stream: true`, `speed`, `max_tokens: 0`. Les sorties structurées sont compatibles batch selon `[SO]`.

**Différences avec Haiku 4.5 qui comptent pour un appel de classification simple, sans thinking, avec `max_tokens`** :

1. **Le thinking est activé par défaut.** `[H55-MIG]` : « Adaptive thinking is on by default, so a response can begin with one or more `thinking` blocks even when the request doesn't set `thinking`. » Sur Haiku 4.5, sans champ `thinking`, il est éteint (`[THINK]`, tableau : « Claude Haiku 4.5 | Thinking off »).
2. **Le thinking consomme `max_tokens` et est facturé en sortie.** `[H55-MIG]` : « Thinking tokens count toward `max_tokens`, so a request with a small `max_tokens` can stop with `stop_reason: "max_tokens"` after a `thinking` block and before any text. » C'est le piège principal pour un classifieur réglé avec un petit `max_tokens`.
3. **On peut l'éteindre** : `thinking: {"type": "disabled"}` est accepté à effort `high` ou moins, 400 à `xhigh` / `max`. `[THINK]` : « Claude Haiku 5.5 also has thinking on by default and accepts `thinking: {type: "disabled"}` at effort `high` or below. » L'autre levier est `output_config.effort: "low"` (défaut `medium`). `[EFFORT]`, `[H55-PROMPT]`. Réserve : `[H55-PROMPT]` : « In Anthropic's testing, telling the model in the prompt to answer directly didn't stop it from thinking. »
4. **`thinking: {"type": "enabled", "budget_tokens": N}` renvoie 400.** `[H55-MIG]`.
5. **Paramètres d'échantillonnage refusés.** `[H55-MIG]` : « If a request includes `temperature`, it must be `1`. If it includes `top_p`, it must be `0.99`, its default. Any other `temperature` or `top_p` value returns a 400 error, including a `top_p` of `1`. So does any `top_k` value, and so does a request that includes both `temperature` and `top_p`. » Un classifieur qui envoie `temperature: 0` casse donc en 400. À retirer.
6. **Le préremplissage de l'assistant est refusé (400), même thinking éteint.** `[H55-MIG]`. Terminer `messages` par un tour utilisateur.
7. **Lire les blocs par `type`, pas par position** : le premier bloc peut être un `thinking` (champ `thinking` vide + `signature` par défaut). `[H55-MIG]`.
8. **Nouveau `stop_reason: "refusal"`** (classifieurs de sécurité, sans repli côté serveur). `[H55-MIG]`, `[H55-PROMPT]` : « If you're moving from Claude Haiku 4.5, these refusals are new. »
9. **Compter à nouveau les tokens** (+ environ 30 %) et revoir `max_tokens` et les estimations de coût. `[H55-MIG]`.
10. Thinking éteint + sortie JSON + outils : le modèle peut sauter un appel d'outil nécessaire. Sans objet pour une classification sans outil. `[H55-PROMPT]`.
11. Priority Tier non pris en charge sur Haiku 5.5. `[H55-MIG]`.

Forme minimale qui en découle pour une classification (assemblée à partir des pages ci-dessus, non exécutée) : `model: "claude-haiku-5-5"`, `max_tokens`, `thinking: {"type": "disabled"}` (ou effort `low` avec une marge dans `max_tokens`), `output_config.format` en `json_schema`, aucun `temperature` / `top_p` / `top_k`, `messages` terminé par un tour utilisateur, lecture du bloc `type == "text"`, gestion de `stop_reason` `max_tokens` et `refusal`.

---

## Non vérifié

- **Mode de comptage du seuil de 100 000 tokens de Haiku 5.5** : aucune page lue (`[PRICING]`, `[H55]`, `[H55-MIG]`, `[H55-NEW]`, `[H55-PROMPT]`, `[CTX]`, `[CACHE]`, `[BATCH]`, `claude.com/pricing`, page d'annonce) ne dit si « prompt » inclut les tokens lus ou écrits en cache, les définitions d'outils, ni sur quel compteur de `usage` le palier est décidé.
- **Requête entière ou seulement l'excédent au tarif haut** : non écrit explicitement. La formulation et le changement du prix de sortie suggèrent la requête entière ; c'est une lecture, pas une citation.
- **Absence d'alias `-latest`** : constatée par absence sur les pages lues, sans phrase officielle qui l'énonce.
- **En-têtes obligatoires de l'API Models** : la référence ne marque aucun en-tête comme requis ; `x-api-key` et `anthropic-version` n'apparaissent que dans l'exemple.
- **Contenu réel d'une réponse `GET /v1/models`** : aucun appel n'a été fait. En particulier non vérifiés : la présence effective de `capabilities.thinking.types.disabled` et `capabilities.server_tools` (décrits par `[OVERVIEW]`, absents du schéma de référence), les valeurs `max_input_tokens` / `max_tokens` renvoyées pour chaque modèle, la valeur de `line` pour Haiku 4.5 et Haiku 5.5, et si la liste contient aussi des alias comme `claude-haiku-4-5`.
- **Date de retrait de Haiku 4.5** : seul le plancher « Not sooner than October 15, 2026 » est publié ; le « pas avant décembre 2026 » est une déduction à partir du préavis de 60 jours.
- **Citations des pages résumées** (`[CACHE]`, `[SO]`, `claude.com/pricing`, annonce) : chiffres recoupés quand c'était possible, texte non vérifié mot à mot. Les minimums cacheables (section 5) et la liste des modèles compatibles sorties structurées ne reposent que sur ces pages résumées.
- **Prix sur Bedrock / Google Cloud** : non relevés (les prix ci-dessus sont ceux de l'API Claude de première partie).

---

## Complément — lecture directe du 08/10/2026 (tableaux bruts)

Relu en Markdown intégral (pas un résumé) pour les modèles absents des sections ci-dessus.

**Prix des générations précédentes encore servies** — `[PRICING]`, tableau « Model pricing » (entrée / écriture cache 5 min / lecture cache / sortie, USD par million de tokens) :

| Modèle | Entrée | Écriture 5 min | Lecture | Sortie |
|---|---|---|---|---|
| Claude Fable 5 | 10 | 12,50 | 1 | 50 |
| Claude Opus 5, 4.8, 4.7 | 5 | 6,25 | 0,50 | 25 |
| Claude Sonnet 5 | 2 | 2,50 | 0,20 | 10 |
| Claude Sonnet 4.6 | 3 | 3,75 | 0,30 | 15 |

- Sonnet 5 est bien à 2 $ / 10 $ : « The $2/$10 per million input/output token pricing for Claude Sonnet 5, announced at launch as introductory pricing through August 31, 2026, is now the standard price. The previously scheduled increase to $3/$15 […] will not occur. » L'ancienne table du code (3 / 15) était périmée.
- Multiplicateurs de cache : « All other models use the standard 0.1x multiplier » (lecture) ; écriture 5 min à 1,25×.
- Palier de Haiku 5.5 : « Claude Haiku 5.5 is priced by prompt length: a prompt of over 100,000 tokens pays higher prices. » Rien sur le décompte du seuil.
- **Tokenizer** : « Claude 4.7 and later models and Claude Mythos Preview use a newer tokenizer […] approximately 30% more tokens for the same text. […] Claude Sonnet 4.6 and earlier models use the previous tokenizer. » Le facteur 1,3 vaut donc pour toute la génération 4.7 et suivantes, pas seulement Haiku 5.5.

**Couper la réflexion** — `[THINK]` :
- Haiku 5.5 : « has thinking on by default and accepts `thinking: {type: "disabled"}` at effort `high` or below ».
- Sonnet 5.5 : « rejects `thinking: {type: "disabled"}` with a 400 error » (réglage le plus bas : `between_tools`).
- Fable 5.1, Fable 5, Opus 5.5 : « reject `thinking: {type: "disabled"}`. Thinking can't be turned off on these models. »
- Opus 5 : accepte `disabled` à effort `high` ou moins.
- L'API Models expose `capabilities.thinking.types.disabled.supported`.

Sortie maximale des générations précédentes (128K hors Haiku 4.5) : reprise de la référence embarquée du skill `claude-api` (24/06/2026), **non relue** sur une page officielle le 08/10.
