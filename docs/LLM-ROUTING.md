# Routage LLM par utilisateur

Décision de Ben (26/09/2026) : **son** usage passe toujours par son abonnement Claude
(backend `claude-cli`, non facturé) ; les utilisateurs externes payants passent par les
crédits API (backend `sdk`, `ANTHROPIC_API_KEY`). Deux règles dures, codées et testées :

1. **Jamais de bascule silencieuse de Ben vers `sdk`.** CLI indisponible (Mac éteint, limite
   d'usage) → `BackendUnavailable` : le job passe en `waiting` et est repris 30 min plus tard.
   Zéro euro dépensé pour Ben.
2. **Jamais un job d'utilisateur externe sur `claude-cli`.** L'abonnement est personnel.

## Exception documentée : la Capture du Réseau (28/09/2026, revue le 13/10/2026)

**Seule** exception à « Vercel n'appelle jamais d'IA » : `POST /api/reseau/extract`
(« Noter une rencontre »). La personne attend la fiche proposée dans la seconde (souvent au
téléphone). Vercel n'appelle que **Gemini**, et seulement pour le **propriétaire** (sa clé, son
coût ; `LEGAL-TODO.md` § 4 : tant que la clé est sur l'offre gratuite, aucune note d'un autre
compte ne doit y passer).

- Fournisseur : Gemini via son endpoint compatible OpenAI — `LLM_BASE_URL`, `LLM_API_KEY`
  (serveur seul, jamais `NEXT_PUBLIC_`, jamais committée ; poussée par `deploy.sh` en variable
  **sensible**).
- **Chaîne de modèles** (`lib/reseau/llm.ts`) : `LLM_MODEL` (défaut `gemini-flash-latest`),
  `LLM_MODEL_FALLBACK` (défaut `gemini-flash-lite-latest`), puis des modèles STABLES nommés
  (`LLM_MODEL_STABLE`, défaut `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`,
  `gemini-3.1-flash-lite` — documentation Google du 13/10/2026). Une autre génération ne
  partage pas le pic de demande de la dernière.
- **Surcharge** (503 « high demand », 429, 5xx, réseau, réponse sans JSON, appel sans réponse) :
  modèle suivant. Chaque appel a SON délai (18 s) ; trois tours au plus, douze appels au plus,
  recul de 1 s puis 2,5 s entre deux tours (ou le `Retry-After` du fournisseur, 5 s au plus) ;
  budget total 35 s, `maxDuration = 60`. Un modèle que Google refuse (404, 400) sort de la
  chaîne sans la casser ; clé refusée (401, 403) : arrêt.
- **Gemini muet, ou compte sans Gemini → la note part en file** : job `llm_job`
  « `capture_extract` » (migration 115, RPC `capture_job_enqueue`). La route rend TOUT DE SUITE
  une fiche minimale, déjà modifiable ; l'écran suit le job (`GET /api/reseau/extract/[id]`,
  toutes les 2 s, une minute au plus) et complète ce que la personne n'a pas touché
  (`mergeDraft`). Le job suit la règle de routage de tous les jobs : propriétaire → `claude-cli`
  sur son Mac (LaunchAgent `com.ben.kairo-capture-worker`) ; autre compte → worker Railway
  `sdk`, interrupteur `KAIRO_CAPTURE_PUBLIC`, plafond global, plafond du compte et quota du
  plan vérifiés AVANT l'appel (`docs/LLM-WORKER.md` § Capture). Jamais « on réessaiera dans
  30 minutes » : lu tout de suite, ou échec dit à l'écran (avec « Relancer la lecture » quand
  cela peut aboutir).
- **Un champ n'est rempli que s'il est dans la note**, quel que soit le lecteur
  (`groundExtraction`) : nom, téléphone, e-mail, ville, poste, rôle, année d'un lien,
  anniversaire, organisation absents de la note sont jetés (une organisation déjà connue du
  compte peut porter son nom de la base) ; un contact existant n'est reconnu que si la note le
  nomme. Résumé, contexte, faits, événements et tags sont des reformulations, relues et cochées
  une à une. Les citations des liens restent vérifiées (`parseExtraction`).
- **Le lien d'une organisation se LIT dans la note** (13/10, second retour de Ben) : « à X »,
  « chez X » → y travaille ; « était à l'X », « ancien de X » → y a travaillé / étudié ; seulement
  si la phrase parle de la personne de la fiche (« sa sœur est chez X » → connaît quelqu'un).
  Le modèle rend le type avec sa citation ; le code la vérifie (`quoteFound`) : ses mots sont
  dans la note, en mots entiers, et elle porte autre chose que le nom de l'organisation (un nom
  seul ne dit aucun lien). Deux mots et 8 caractères, ou plus courte si elle nomme
  l'organisation (« a qrt » était jetée avant le 13/10 : c'était la cause des liens restés « à
  préciser »). **Limite assumée** : le code ne juge ni le sens des mots ni de QUI parle la
  phrase — c'est le modèle ; une citation exacte mais mal attribuée passerait. Aucune règle du
  code ne déduit un lien.
- **Un lien que la note ne dit pas reste « à préciser »** : il s'enregistre tel quel (colonne
  vide, migration 117) et ne bloque plus la création de la fiche. Il se précise dans la fiche,
  ou par une note suivante (« à préciser → y travaille », sur le même lien, sans doublon). Il
  n'est jamais lu comme « y travaille » ni pris pour un poste principal.
- **Qui fait quoi** : le résumé garde chaque fait attaché à la personne dont la note le dit
  et parle comme l'auteur (« mon cousin », « m'a présenté ») ; un proche cité n'est ni la
  personne de la fiche ni une fiche à créer ; `met_context` (« Rencontre ») dit comment
  l'auteur la connaît ; une recommandation (referral, cooptation) est toujours notée dans les
  faits, type « Contexte » ; le poste reste vide si la note ne le dit pas.
- **Une réponse mal formée** : fiche recopiée sous « properties » (la forme du schéma), une
  fermeture en moins — deux lectures sur six avec le prompt d'avant, aucune depuis la consigne
  « à plat » (essais réels du 13/10). La tolérance reste (`unwrapSchemaEcho`, `jsonFromText`,
  `capture_extract.parse_answer`), mais on ne referme qu'une fiche ENTIÈRE : la réponse finit
  sur une fermeture et porte sa dernière clé. Une réponse coupée en route — ou que Gemini dit
  coupée par sa limite de sortie (`finish_reason: length`) — n'est pas une réponse.
- **Essayer le prompt sur le vrai modèle** : `cd scraper && uv run python capture_probe.py
  --runs 5` (notes fictives, backend du propriétaire, rien de facturé). Les tests disent ce que
  le code fait d'une réponse, pas ce que le modèle répond. Les exemples du prompt ne reprennent
  aucune note d'essai (sinon le modèle récite l'exemple). Gemini ne se teste pas hors de
  Vercel : pas de clé en local.
- **Rien n'est repris à la personne** (`mergeDraft`) : un champ qu'elle a touché garde sa
  valeur. Si la lecture reconnaît un contact existant alors qu'elle a déjà tapé un nom ou réglé
  un lien, la fiche reste la sienne et l'écran propose « Compléter sa fiche ».
- **Le même prompt des deux côtés** : `systemPrompt` (app) et `capture_extract.system_prompt`
  (worker) sont deux copies tenues par un fichier témoin,
  `scraper/tests/fixtures/capture/prompt.json`. Du job ne partent que la note et son contexte
  (date, contacts connus, tags), bornés par la RPC — jamais une règle ni un modèle.
- **La note ne reste pas en file** (elle parle de tiers) : effacée quand l'écran ferme son job
  (`DELETE /api/reseau/extract/[id]` → `capture_job_close`), à la note suivante du compte, et
  par le ménage du worker (`capture_job_purge` : passé 10 minutes, toutes les 5 — 15 minutes
  en file au plus). Elle n'apparaît dans aucun journal : côté app, `logEvent` avec le modèle,
  le statut et le code du fournisseur, jamais son texte libre (`docs/OBSERVABILITY.md`) ; côté
  worker, d'une panne on ne garde que le type et le statut.
- Coût borné : cadence par compte (`capture` 30 / h sur la route, `capture_job` 30 / h dans la
  RPC), note ≤ 6 000 caractères, sortie ≤ 2 000 tokens. La route refait elle-même le contrôle
  de session **avant** fixtures et IA. Exception : bypass de développement explicitement
  activé, hors production et sur un hôte local seulement.
- Une notification LinkedIn courte (« X a commencé un nouveau poste chez Y ») est lue SANS
  IA (`lib/reseau/job-change.ts`).
- Rien n'est écrit par ces routes dans le Réseau : elles rendent un brouillon ; l'écriture
  attend la validation.
- Code : `app/src/lib/reseau/llm.ts` (chaîne Gemini), `capture-read.ts` (qui lit, ce que
  l'écran apprend), `capture.ts` (prompt, garde-fous, fusion), `capture-server.ts`,
  `app/api/reseau/extract/` ; `scraper/capture_extract.py`, `llm_worker.py` (`run_capture_job`,
  `serve_captures`).

Tout le reste de l'IA Kairo (notation, échéances, exigences, candidatures) reste dans la
file `llm_job` exécutée par le Mac, comme décrit ci-dessous.

## Bilan des Échéances (20/10/2026) — par la file, jamais par Vercel

La page Échéances lit un bilan libre collé par la personne (« Fait / Mardi 20/10 : 13h00–13h30
entretien Teams… / En attente de réponse / Refus »). Vercel n'appelle aucun modèle : la route
`POST /api/agenda/bilan` enfile un job `agenda_extract` (RPC `agenda_job_enqueue`, migration 161 :
8 000 caractères au plus, rien d'autre dans le job, 20 par heure), et l'écran suit sa lecture
(`GET /api/agenda/bilan/[id]`) puis ferme le job (`DELETE`, bilan et lecture effacés de la ligne).

- Même voie rapide que la Capture (`FAST_LANES` dans `llm_worker.py`) : propriétaire → `claude-cli`
  (son Mac, LaunchAgent `com.ben.kairo-capture-worker`), autres comptes → worker Railway `sdk`,
  interrupteur `KAIRO_AGENDA_PUBLIC` (absent = ouvert), plafond global, plafond du compte, quota
  `agenda_extractions_per_month` (30 / 300, défaut du 20/10 à confirmer par Ben) vérifiés AVANT
  l'appel ; bilan de plus de 3 minutes, panne ou refus : job fermé avec sa raison, dite à l'écran ;
  `agenda_job_purge` (avec le ménage de la Capture) efface tout bilan resté plus de 10 minutes.
- **Le modèle ne fait que citer** (`scraper/agenda_extract.py`, prompt en une seule copie) : chaque
  champ de sa réponse est un extrait du bilan, ou null ; aucune date calculée.
- **L'app décide** (`app/src/lib/agenda/`) : chaque citation retrouvée dans le texte (sinon
  l'élément est écarté et compté), dates lues par le code dans le fuseau du compte (`when.ts` :
  « ~ » reste approximatif, une date illisible reste vide et le dit), rattachement aux
  candidatures par nom ou alias explicite du Réseau (`bilan.ts`), propositions à valider.
- Essai réel : `cd scraper && uv run python agenda_probe.py` (bilans fictifs, abonnement du
  propriétaire). Le 20/10 : 21 éléments sur 21 cités, aucune date calculée.

## « Mon CV » : job `cv_sheet` (20/10/2026, migration 165)

Vercel n'appelle aucun modèle. La page « Mon CV » marque des lignes « à proposer »
(`cv_sheet_request`, RPC bornée : 60 lignes à la fois, 60 demandes par heure) ; un seul job
`cv_sheet` ouvert par compte vide la file de ses lignes, **une ligne = un appel = un élément du
quota** `cv_sheets_per_month` (20 / 200, défaut à confirmer, hors offre affichée).

- Propriétaire → `claude-cli` (Mac : la voie rapide de `--captures` prend une ligne par passage,
  le LaunchAgent `--once` jusqu'à 20) ; tout autre compte → `sdk` (Railway, même voie rapide),
  quota et plafonds vérifiés avant chaque appel, `KAIRO_CV_PUBLIC=0` coupe.
- Le modèle ne lit que les lignes du CV que la personne a validées, ce qu'elle a écrit pour la
  ligne, sa ligne parente et ses puces, et les faits de parcours de son profil candidat (études,
  emplois, compétences, langues — jamais les notes ni l'identité) : jamais le PDF, jamais l'en-tête
  (il n'est pas enregistré) ; une adresse e-mail ou un téléphone écrit dans une ligne est retiré
  du prompt, et une ligne qui en porte est écartée au découpage.
- `scraper/cv_sheet.py` ancre la réponse avant de l'écrire : citation absente de sa source →
  retirée ; texte au nombre absent des sources → jeté (`apply/figures.added`) ; lien sans source
  → jeté ; Mermaid nettoyé (pas de `click`, de lien, de balise). L'écran rejoue citations et
  nombres (`app/src/lib/cv/sheet.ts`) et marque « à confirmer » ce qui n'a plus de source ; les
  deux suivent les témoins `scraper/tests/fixtures/cvprep/`.
- Le worker n'écrit que `cv_line.proposal` (droits par colonne) ; ce que la personne a écrit
  (`sheet`) n'est jamais remplacé. Un échec (quota, plafond, coupé, panne) se dit sur la ligne
  (`proposal_error`), jamais avec du contenu dans la file ni dans un journal.

## « Mon CV » adapté à une offre : job `cv_jury` (21/10/2026, migration 179)

Vercel n'appelle aucun modèle. « Adapter mon CV à cette offre » appelle `cv_jury_request` (RPC
bornée, 20 demandes par heure avec la Demande en plus) : la base COPIE le CV de base (les Lignes
non retirées de `cv_line`, jamais une Version adaptée) dans `cv_adaptation.base` et ouvre (ou
reprend) le seul job `cv_jury` du compte. **Une passe du Jury = trois appels en même temps = 1 du
quota `cv_sheets_per_month`** (décision de Ben, 21/10) ; la Demande en plus (deux par passe) est
un appel de plus, compté dans la dépense mais pas comme un nouveau jury.

- Propriétaire → `claude-cli` (Mac : voie rapide de `--captures`, sinon le LaunchAgent toutes les
  30 min), trois `claude -p` en parallèle sur un slot à trois (`lane` « cv-jury ») ; tout autre
  compte → `sdk` (Railway), interrupteur `KAIRO_CV_PUBLIC`, plafond global, plafond et quota du
  compte vérifiés AVANT la passe. Hors quota : `jury_status` = quota, l'écran garde l'édition à
  la main et le PDF.
- Les trois Juges (`scraper/cv_jury.py`) lisent l'offre (titre, entreprise, lieu, texte borné à
  8 000 caractères), les Lignes étiquetées L1…, les notes de la personne (N…) et les faits de
  parcours de son profil (P). Jamais l'en-tête ni le PDF ; une coordonnée écrite dans une ligne
  est masquée ; une note scolaire est remplacée par ⟦G1⟧, ⟦G2⟧… que le modèle recopie et que le
  code remet (une Correction qui en perd une est écartée). Le worker ne lit pas la colonne
  `header` (droits par colonne).
- Ancrage (`cv_jury.ground`) : Correction = `rewrite` / `clarify` / `move` / `remove`, rien
  d'autre ; nombre, lien ou note absents des Sources (Lignes, notes, profil, Demande en plus —
  jamais l'offre) → Correction écartée, l'Objection reste avec la raison ; terme nouveau sans
  Source → « à confirmer » (le bouton dit « Je confirme »), sauf dans une ligne de compétences où
  il fait écarter la Correction ; un déplacement reste parmi les Lignes du même niveau, ou fait
  passer une rubrique entière avant une autre. Dédoublonnage : même Ligne, même geste → une
  Objection, Juges et raisons réunis, Gravité la plus haute.
- Le worker n'écrit que `objections`, `jury_*`, `request_corrections`, `request_status`,
  `request_at` ; une passe relancée pendant l'appel n'est pas écrite (garde sur
  `jury_requested_at`). Le PDF se compose dans l'app, sans modèle (ADR 0003).

## « Mon CV » : Discussion d'une Ligne (job `cv_chat`) et jury sans offre (02/11/2026, migration 198)

Vercel n'appelle aucun modèle. Un message de la Discussion (`cv_chat_send`, 4 000 caractères, clavier ou voix —
seul le TEXTE de la dictée part, jamais l'audio) ou un Matériau envoyé depuis Claude (`cv_material_add`, MCP,
20 000 caractères) passe la Discussion de la Ligne en file et ouvre (ou reprend) le seul job `cv_chat` du compte.
**Un tour = un appel = 1 du quota `cv_chat_turns_per_month`** (100, défaut à confirmer par Ben, hors offre
affichée ; ≈ 0,003 $ le tour par Haiku 5.5 au majorant).

- Propriétaire → `claude-cli` (voie rapide de `--captures`, une Discussion par passage) ; tout autre compte →
  `sdk` (Railway, même voie rapide), interrupteur `KAIRO_CV_PUBLIC`, plafonds et quota vérifiés AVANT l'appel.
- Le modèle lit la Ligne, son entrée et ses puces (L…), ce que la personne a dit (P…), les Matériaux (M…), son
  ancienne fiche (N), ce qu'elle a écrit dans sa Fiche (F…, définitif), la Fiche du tour précédent, ses faits
  de parcours (PR) — notes scolaires et coordonnées masquées partout. Les questions de Kairo sont dans le fil
  mais ne sont jamais des Sources.
- `scraper/cv_chat.py` ancre la réponse : un fait sans citation retrouvée mot pour mot est jeté ; un nombre, un
  outil (stack) ou un lien absents des Sources aussi ; une réponse à une question probable n'est gardée que
  sourcée ; la question suivante qui avance un chiffre inventé est remplacée par une question neutre.
  L'écran et le MCP revérifient chaque citation (`app/src/lib/cv/fiche.ts`, copié par `sync:cv`).
- Le worker n'écrit que `cv_line_chat` (fiche, état) et ajoute la question de Kairo — seulement si rien n'est
  arrivé pendant l'appel (garde sur `requested_at`) ; il ne touche jamais `cv_line.sheet` (la personne).
- **Latence mesurée** (essai réel du 03/11, CLI sur le Mac du propriétaire) : 12 à 28 s par tour, 88 s quand la
  Fiche dépasse 35 éléments avec un Matériau. Par l'API (Haiku 5.5, comptes publics) : quelques secondes plus
  l'attente de la voie rapide (2 s). L'écran montre « Kairo range ta fiche… » et la personne peut continuer à
  écrire. La règle « Vercel n'appelle pas de modèle » n'est pas cassée ; si la latence du propriétaire gêne,
  piste à mesurer : ne renvoyer que les nouveaux éléments (la Fiche entière est réécrite à chaque tour).
- **Le Crible** (jury sans offre) suit le job `cv_jury` existant : même quota (une passe = 1), même ancrage ; les
  Cibles (intitulé, mots-clés, entreprises rêve et cible, copiées par la RPC) remplacent l'offre et ne sont jamais
  une Source. **Chef du jury** (les deux jurys) : un quatrième appel, après les trois Juges, range l'ordre de
  bataille (3 à 6 corrections, portée « toutes les candidatures » / « ici ») ; il ne cite que des Objections
  existantes ; s'il échoue, l'ordre est celui de la Gravité. Le verdict d'une phrase de chaque Juge est gardé
  s'il n'avance aucun chiffre absent du CV et de l'offre (coupé au mot au-delà de 240 caractères). Essai réel
  (03/11) : 113 à 123 s pour le Crible et une offre, l'un après l'autre.

## Schéma

```
                 ┌──────────────── app (Vercel) ────────────────┐
 clic            │ enqueueLlmJob(kind, payload)                 │   aucun appel LLM
 « Préparer… » ─►│ backend = backendFor(email session, owner)   │─► insert llm_job
                 └──────────────────────────────────────────────┘
                                          │
              ┌───────────────────────────┴───────────────────────────┐
              ▼                                                       ▼
   llm_job.backend = claude-cli                              llm_job.backend = sdk
   worker Mac de Ben (LaunchAgent                            worker serveur (Railway,
   com.ben.kairo-llm-worker, /30 min)                        en continu, inactif sans clé)       
   llm_worker.py --backend claude-cli --once                 llm_worker.py --backend sdk --loop
              │                                                       │ check_quota AVANT
              ▼                                                       ▼
   script du kind (score / rescore / deadlines / requirements / apply_plan) en sous-processus,
   KAIRO_USER_EMAIL + KAIRO_LLM_JOB_ID posés → resolve_for_user() → client du bon backend
              │                                                       │
              └── CLI : rien d'écrit (0 $)                   llm_usage (tokens, coût, modèle) ◄─┘
```

- `scraper/scoring/routing.py` : `backend_for(email)`, `resolve_for_user()` (garde-fous :
  un client facturé pour le propriétaire = `RoutingError` ; la CLI pour un tiers =
  `RoutingError` ; backend absent = `BackendUnavailable`), `check_quota()`, `record_usage()`.
  `--backend mock` est le seul override accepté (tests).
- `app/src/lib/llm-routing.ts` : `backendFor()` (même règle) ; `enqueueLlmJob()` dans
  `data-actions.ts` (l'app enfile, n'appelle jamais).
- Tables (migration 016, additive, RLS propriétaire) : `llm_job`, `llm_usage`, `llm_quota`,
  vue `kairo_users` (email → id, service_role seulement).
- Workers : `scraper/llm_worker.py` (un backend par worker, liste blanche des kinds et des
  options du payload, `attempts`, reprise 30 min, abandon après 6 tentatives).

## Usage et plafonds

`llm_usage` ne reçoit que les jobs **facturés** (`sdk`). Avant chaque job `sdk`, `check_quota`
vérifie dans cet ordre, et refuse sans aucun appel (`QuotaExceeded`, job `waiting`) :

1. **plafond global** — dépense du mois de TOUS les comptes + estimation du job contre
   `KAIRO_SPEND_CAP_USD` (50 $ si absent, 0 = tout bloquer). Refus = `GlobalCapReached`, revérifié
   toutes les 6 h (Ben peut relever le plafond), sans user les tentatives du job ;
2. **plafond du compte** — 0,50 $ (gratuit) ou 4 $ (Pro) par mois, ou `llm_quota.monthly_usd` s'il
   existe ; reprise le 1er du mois suivant ;
3. **quota du plan** pour le `kind` (offres / jour, dossiers / mois) ; reprise le lendemain ou le 1er.

Les sommes sont faites en base (RPC `llm_spend_usd`, migration 040, `service_role` seulement) ; sans
la 040, repli paginé. Chiffres et coûts : `docs/PRICING-DECISIONS.md`.

## Comptes non propriétaires (lancement public)

Worker `sdk` sur Railway, en continu : `docs/LLM-WORKER.md`. Il ne connaît que la notation d'un
compte (`rescore` → `account_score.py`) : règles du profil du compte, puis l'IA sur la tête
du classement, écriture dans `opportunity_user`. Prompt et version de note viennent de la table
`profile` du compte (`scoring/account.py`) — jamais de `profile.yaml` / `me.yaml`, ni du plafond
« poste salarié » de Ben. La CI GitHub ne détient plus la clé Anthropic.

## Chantier backend LLM (27/09) — ce qui s'ajoute au routage

Sept points, tous mesurés ou testés en mock (aucun appel payant) ; le code de scoring est
découpé en `scoring/backends.py` (transport), `scoring/limiter.py` (budget global),
`scoring/batches.py` (Message Batches), `scoring/jobs.py` (file), `scoring/routing.py` (règle
par utilisateur), `scoring/llm.py` restant l'interface des scripts.

### 1. CLI isolée — un appel `claude -p` ne charge plus tout Claude Code

Mesure du 26/09 (même prompt minuscule, Haiku 4.5) :

| | avant | après |
|---|---|---|
| tokens d'entrée | 41 939 (3 + 28 409 en création de cache + 13 527 lus) | 1 220 (1 894 avec `--json-schema`) |
| durée | 5,4 s | 3,0 s |
| coût nominal | 0,058 $ | 0,0028 $ |
| processus annexes lancés | 7 (obs-send.sh ×3, send_event.py ×3, kairo-run-finished) | 0 |

Avant, le modèle lisait aussi le `CLAUDE.md` du projet et répondait à côté du prompt. Flags
(`scoring/backends.py`, noms vérifiés dans `claude --help` 2.1.263) : `--system-prompt` et `-p`
séparés, `--setting-sources project` dans un cwd vide dédié (`~/.kairo/llm-cwd`, aucun réglage ni
hook ni CLAUDE.md), `--strict-mcp-config --mcp-config '{"mcpServers":{}}'`, `--tools ""`,
`--no-session-persistence`, `--disable-slash-commands`, `--no-chrome`, `--json-schema` quand un
schéma est fourni (la CLI renvoie `structured_output` déjà parsé). `--bare` est exclu : il ignore
l'OAuth, donc l'abonnement. L'environnement est nettoyé de tout `ANTHROPIC_*`.

### 2. Budget de concurrence global (inter-processus)

`KAIRO_LLM_MAX_CONCURRENCY` slots (défaut 2), **1 sur batterie** (`pmset -g batt`, sondé au plus
une fois par minute et par process ; sans `pmset` aucune restriction), un verrou `flock` par slot
dans `~/.kairo/locks/llm-slot-{i}` : tout appel LLM réel, de n'importe quel script, prend un slot.
Les `--workers` restent mais sont plafonnés par ce budget (message « 3 demandés, budget global :
2 ») ; `rescore_all.sh` et `deadlines_all.sh` partent avec `WORKERS=${KAIRO_LLM_MAX_CONCURRENCY:-2}` ;
`ClaudeCLIClient` abaisse la priorité du process (`nice 10`, hérité par chaque `claude -p`).

### 3. `requirements.py` par lots de 5

`--batch-size` (défaut 5) annonces par appel, réponse `{"items": [...]}` indexée par id et validée
STRICTEMENT (id manquant → relancé seul, id inattendu → ignoré, JSON cassé → chaque annonce
relancée seule), schéma `REQUIREMENTS_SCHEMA` ; `validate()` (citations vérifiées) et le format en
base sont inchangés.

### 5–6. Backend sdk : sorties structurées, cache, Message Batches

- `output_config.format` (schéma JSON) pour la notation, les échéances et les exigences ; parsing
  tolérant conservé pour la CLI sans schéma.
- `cache_control` sur le system **seulement** s'il dépasse le minimum cacheable du modèle
  (table `scoring/models.py` : 512 tokens pour Haiku 5.5 et la génération courante ; Haiku 4.5 =
  4 096) — avec Haiku 5.5, le system de notation (≈ 1 700 tokens) est marqué ; avec Haiku 4.5 non.
- Jobs de masse (rescore, requirements, deadlines) : un lot Message Batches par vague (50 % moins
  cher), id du lot persisté dans `llm_job.batch` AVANT le polling → reprise si le process meurt
  (`scoring/batches.py`, registre `JobLedger`). Le `custom_id` de chaque requête est une empreinte
  du CONTENU (`llm.content_key` = ids des lignes du lot), jamais la position : après une
  interruption, le lot n'est repris que si la sélection est identique — sinon un nouveau lot, et
  jamais un score écrit sur une autre offre. `score.py` (scan du jour) reste en appels directs.
  Activé par le worker via `KAIRO_LLM_BATCH_MODE=1` (jobs sdk uniquement) ; une passe interrompue
  (6 h) remet le job en `waiting` en gardant le registre.

### 7. File : progression, usage, idempotence (migration 018, additive)

- `llm_job.progress` `{planned, scored, remaining, passes}` et `llm_job.usage` (cumul tokens /
  coût, tous backends — la CLI compte ses tokens sans rien facturer ; `llm_usage` reste réservée
  aux jobs facturés) : chaque passe écrit un JSON (`--usage-json`) que `llm_worker.py` cumule ; un
  job `rescore` enchaîne des passes bornées (`MAX_PASSES`) jusqu'à « Rien à noter ».
- Index unique partiel `(user_id, kind)` sur les jobs ouverts : un seul job en attente / en cours
  par type, quoi qu'il arrive (app et CI en même temps). Réclamation ATOMIQUE par le worker
  (`UPDATE … WHERE status IN (queued, waiting)`) : LaunchAgent et `nightly_update.sh` peuvent se
  croiser sans exécuter deux fois le même job.
- RPC `llm_job_enqueue(kind, payload)` (security invoker, RLS 014 ; 019 : le backend vient de
  `kairo_is_owner()`, la seule adresse en dur reste celle de la 014) : l'app enfile un `rescore`
  quand l'intitulé ou les mots-clés changent (`saveProfile` → `profileMakesScoresStale`), avec
  `payload.estimated` = offres notées à renoter ; `llm_backend_for(email)` reste disponible.
- Réglages → « Notation par l'IA » : « N offres à renoter · en attente / en cours (S notées) /
  terminé / en échec · backend · tokens ».
- `llm_enqueue.py` (CI après ingestion : `rescore --if-unscored`, ou à la main) ;
  **enfilement du scan (15/12)** : `research_programs.py enqueue`, `apply_policy.py enqueue` et `llm_enqueue.py` sans
  `--user` trouvent le propriétaire par la base (`routing.owner_for_enqueue` → `db.owner_id`, `kairo_owner_id()`),
  jamais par ALLOWED_EMAIL (absente de Railway : aucune lecture `research_read` enfilée du 02/11 au 15/12) ;
  le job part en `claude-cli`. Base coupée : message + exit 0.
  `nightly_update.sh` consomme la file (étape 0/3) avant son rescore habituel.

## Reste à décider (Ben)

Pro annuel, valeur de `KAIRO_SPEND_CAP_USD`, et qui extrait échéances et exigences du catalogue
public (voir `docs/LLM-WORKER.md`, limites connues).

## Entretiens : Réponse de référence d'un exercice (job `interview_reference`, 14/12/2026, migration 249)

Ni Vercel ni le MCP n'appellent un modèle. Un clic sur « Réponse » dans la fiche d'un entretien, ou l'import
d'une transcription, demande la réponse (`interview_reference_request`, 60 exercices par appel, 60 appels par
heure, abonnement requis) et ouvre (ou reprend) le seul job `interview_reference` du compte. **Une réponse = un
appel = 1 du quota `interview_references_per_month`** (40, défaut à confirmer par Ben, hors offre affichée ;
≈ 0,001 $ la réponse au majorant).

- Propriétaire → `claude-cli` (voie rapide, deux réponses par passage) ; tout autre compte abonné → `sdk`,
  interrupteur `KAIRO_REFERENCE_PUBLIC`, plafonds et quota vérifiés AVANT chaque appel. Modèle : celui du suivi
  des modèles (`scoring/models.py`), jamais un nom dans le module.
- Le modèle ne lit que la question et son contexte (`interview_reference_work` : entreprise, poste, type,
  énoncé, règles, signature). Jamais la réponse de la personne, ses notes ni la transcription. Il ne sait donc
  rien d'elle : une question sur son parcours reçoit une trame à remplir, pas un faux récit.
- `scraper/interview_reference.py` refuse une réponse vide, coupée dans un bloc de code ou trop longue, et retire
  titres, liens, images et balises. L'échec (abonnement, quota, plafond, service coupé, panne) se dit sur
  l'exercice ; une réponse déjà écrite reste lisible si sa nouvelle version échoue.
