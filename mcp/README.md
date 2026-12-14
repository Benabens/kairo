# Kairo MCP

Serveur [MCP](https://modelcontextprotocol.io) qui expose le compte Kairo d'un utilisateur à
un client MCP (Claude Code, Claude Desktop, claude.ai) : ses offres, ses échéances, son suivi
de candidatures. **v0.2 (socle v2) : lecture seule, transport stdio, utilisé par Ben en local ;
registre déclaratif, serveur « dual-era » (MCP 2025-11-25 et 2026-07-28).** Architecture,
contrats et brief des phases suivantes : [`ARCHITECTURE.md`](ARCHITECTURE.md).

Le code est déjà celui de la version publique sur un point essentiel : **aucune clé
service_role**. Tout passe par la session Supabase de l'utilisateur connecté, donc par la RLS
du compte (`docs/TENANCY.md`) — exactement comme le client navigateur de l'app
(`app/src/lib/supabase.ts`).

## Outils exposés

Écritures de suivi : `marquer_candidate` crée ou déplace une carte directement en Candidaté ;
`changer_etape` accepte une date passée ; `changer_etape_lot` accepte des lignes hétérogènes
(`candidature_id` ou `offre_id`, étape et date), y compris `retirer` pour une carte Repéré intacte.
Un lot demande une seule confirmation et rend un seul jeton `annuler`.

| Outil | Description | Filtres |
|---|---|---|
| `inbox` | La file « prochaines offres à candidater » (= l'Inbox) : toutes les offres vivantes sans candidature, triées par note, avec l'adresse directe du formulaire, la plateforme, « compte requis », les candidatures déjà parties dans la firme et la règle de la firme avec sa phrase source ; paginée par curseur (migration 199) | `limite`, `curseur`, `type`, `pays`, `entreprise`, `score_min`, `inclure_deja_candidate` |
| `meilleures_offres` | Les offres les mieux notées du compte — la même file que `inbox`, sans les offres ignorées par défaut | `type`, `pays`, `entreprise`, `score_min`, `limite`, `inclure_ignorees` |
| `offre` | Détail d'une offre (score, raison, échéance, lien, éligibilité) | `id` |
| `echeances` | Offres dont la date limite tombe dans les N prochains jours | `jours`, `limite` |
| `suivi` | Candidatures en cours et dernière réponse (oui/non/en attente), paginées ; notes omises par défaut | `limite`, `curseur`, `inclure_notes` |
| `courrier_a_verifier` | File Courrier « À vérifier », sans corps d'e-mail, avec proposition et candidatures possibles | `limite`, `curseur` |
| `appliquer_courrier` ✍︎ | Rattache, crée ou écarte par les mêmes RPC que les boutons du Courrier | `id`, `candidature_id`, `action` |
| `chercher` | Recherche texte libre (titre, entreprise) | `texte`, `limite` |
| `ajouter_wishlist` ✍︎ | Ajoute une offre au Pipeline (« Repéré »), comme « Suivre » | `offre_id` |
| `changer_etape` ✍︎ | Déplace une candidature d'étape (Candidaté, Entretien…) | `candidature_id`, `etape` |
| `noter_candidature` ✍︎ | Ajoute une note à la timeline (n'écrase jamais) | `candidature_id`, `note` |
| `mettre_de_cote` ✍︎ | Écarte une offre pas encore suivie, comme « Ignorer » | `offre_id` |
| `preparer_candidature` ✍︎ | Fait préparer le brouillon du dossier (rien n'est envoyé) ; tâche MCP si le client sait | `candidature_id` |
| `changer_etape_lot` ✍︎ | Déplace jusqu'à 25 candidatures d'un coup : un aperçu, une confirmation, un résultat par ligne | `candidature_ids`, `etape` |
| `retirer_du_pipeline` ✍︎ | Retire une carte « Repéré » jamais touchée, comme « Retour dans l'Inbox » (sinon refus) | `candidature_id` |
| `ajouter_offre` ✍︎ | Ajoute une offre par son adresse, jamais lue par Kairo (catalogue reconnu, sinon offre privée) | `url`, `titre`, `entreprise`, `lieu`, `espace` |
| `annuler` ✍︎ | Défait une écriture précédente par son jeton (7 jours), refuse si la ligne a bougé depuis | `jeton` |

Entretiens, préparation, leviers, courrier, recandidature (phase 5b) : [`docs/capacites.md`](docs/capacites.md) ;
rattacher un entretien à une candidature (`entretiens_a_rattacher`, `rattacher_entretien` ✍︎,
`detacher_entretien` ✍︎) : [`docs/rattacher-entretien.md`](docs/rattacher-entretien.md) ; noter un entretien ou un test,
ses exercices, ses réponses, son résultat (`ajouter_entretien` ✍︎, `ajouter_exercices` ✍︎, `ajouter_reponse` ✍︎,
`mettre_a_jour_entretien` ✍︎, `ajouter_capture` ✍︎, `importer_transcription` ✍︎) : [`docs/entretiens-ecriture.md`](docs/entretiens-ecriture.md).

✍︎ = écrit dans le compte : **chaque écriture est d'abord confirmée par la personne**, aucune écriture
avant le « oui », paywall vérifié avant la question, rejeu sans double écriture. Un client avec
élicitation affiche une case à cocher ; un client sans (Cowork) reçoit un **aperçu** (avant → après,
jamais une erreur) et rappelle avec `confirme: true` après l'accord donné dans la conversation.
Chaque écriture rend un jeton pour `annuler` : [`docs/confirmation.md`](docs/confirmation.md)
(migration 201). Aucun outil n'envoie de candidature. Détail, règles, tâches (extension Tasks 2026)
et migration 186 : [`docs/ecriture.md`](docs/ecriture.md).

Toutes les requêtes lisent la vue `my_opportunity` et la table `application` — jamais de
recalcul de score ou de classement : la note vient telle quelle de `scraper/scoring/ranking.py`.

## Installation

```bash
cd mcp
npm install --include=dev   # --include=dev : nécessaire si npm est configuré avec omit=dev
cp .env.example .env   # renseigner KAIRO_SUPABASE_URL et KAIRO_SUPABASE_ANON_KEY
npm run build
```

## Connexion (une fois, par Ben)

Le serveur a besoin d'une session utilisateur (pas d'un mot de passe, pas de clé service_role).
Le script `login.ts` ouvre le même flux que la page de connexion de l'app :

```bash
npm run login -- ton-adresse@exemple.com
```

1. Un lien magique est envoyé à cette adresse (compte Kairo **déjà existant** — l'inscription se
   fait par l'app, pas ici : `shouldCreateUser: false`).
2. Ouvrir sa boîte mail, copier le lien reçu (ou juste le code après `token_hash=`), le coller
   dans le terminal.
3. La session (access + refresh token) est écrite dans `~/.kairo/mcp-session.json` (permissions
   `0600`). Le serveur la relit à chaque démarrage et réécrit le refresh token à chaque rotation
   — pas besoin de se reconnecter tant que le refresh token reste valide.
   **Plusieurs clients à la fois** (Claude Code + Claude Desktop + plusieurs sessions) : sûr depuis le
   26/10 — un seul processus renouvelle, sous verrou (`~/.kairo/mcp-session.json.lock`), les autres
   reprennent ses jetons (avant : réutilisation du refresh token → Supabase révoquait la session).
   Session révoquée malgré tout : `npm run login` une fois, puis redémarrer les clients.

Évals de sélection d'outils (appels réels à l'API, hors CI) : `evals/RAPPORT.md`. Revue de sécurité :
`SECURITY-REVIEW.md`. Conformance (2025-11-25 et 2026-07-28, suite officielle) : `docs/conformance.md`.

Connexion Google (alternative, nécessite d'avoir ajouté `http://127.0.0.1:8765/callback` aux
Redirect URLs du projet Supabase Auth — une fois, dans le tableau de bord Supabase) :

```bash
npm run login -- --google
```

**Le test réel sur le compte de Ben (les offres qui remontent, les échéances, le suivi) reste à
faire par lui** — cette session ne peut pas se connecter à sa place.

## Utilisation dans Claude Code

```bash
claude mcp add kairo -s user -- node --env-file=/chemin/absolu/vers/kairo/mcp/.env /chemin/absolu/vers/kairo/mcp/dist/server.js
```

(après `npm run build` ; ou pointer sur `npx tsx mcp/src/server.ts` en développement, sans build).

## Utilisation dans Claude Desktop

Ajouter dans la configuration MCP de Claude Desktop (`claude_desktop_config.json`) :

```json
{
  "mcpServers": {
    "kairo": {
      "command": "node",
      "args": ["/chemin/absolu/vers/kairo-mcp/mcp/dist/server.js"],
      "env": {
        "KAIRO_SUPABASE_URL": "https://<project-ref>.supabase.co",
        "KAIRO_SUPABASE_ANON_KEY": "<clé anon>"
      }
    }
  }
}
```

Puis redémarrer Claude Desktop. La session reste celle écrite par `npm run login` (pas besoin de
la repasser en variable d'env).

## Tests

```bash
npm run verify     # typecheck (sources + tests) · biome · tests · build
npm test           # tsx --test 'src/**/*.test.mts'
npm run format     # biome check --write src
```

Les tests ne touchent jamais un vrai Supabase : `src/testing/fake-supabase.ts` simule le
query-builder PostgREST (filtres, tri, limite, jointure) sur des fixtures en mémoire
(`src/testing/fixtures.ts`). `src/server.test.mts` connecte un vrai `Client` du SDK MCP au
moteur en mémoire ; `src/transport/stdio.test.mts` lance le vrai serveur stdio en processus
enfant et le pilote en legacy (`initialize`) puis en 2026-07-28 (`server/discover`, `_meta`).

## Ajouter une capacité

Un fichier dans `src/capabilities/{tools,resources,prompts,apps}/` qui fait
`export default defineTool({...})` (ou `defineResource`, `definePrompt`, `defineApp`) : il est
découvert au démarrage, aucun fichier partagé à éditer. Règles : `src/capabilities/README.md`.

## Passage en public

Le plan détaillé (HTTP + OAuth, écriture + Tasks, ressources / prompts, MCP Apps) est dans
[`ARCHITECTURE.md`](ARCHITECTURE.md) § 13. Notes historiques de la v1 :

1. **Transport HTTP streamable** — remplacer `StdioServerTransport` par le transport HTTP du
   SDK (`StreamableHTTPServerTransport`), une session par connexion. Le code des 5 outils et de
   `kairo/queries.ts` ne change pas : seule la couche session change (ci-dessous).
2. **OAuth par compte Kairo** — le serveur devient un client OAuth de son propre projet
   Supabase Auth (flux autorization code + PKCE, comme `signInWithOAuth` côté app) : chaque
   connexion MCP obtient SA session, jamais une session partagée. `login.ts` disparaît (son rôle
   est repris par le flux OAuth standard que les clients MCP (Claude Desktop, claude.ai) savent
   déjà driver).
3. **Quota** — même mécanique que l'app (`rate_limit_rule` / `rate_limit_hit()`,
   `docs/ABUSE-LIMITS.md`) : un appel d'outil MCP compte comme une requête authentifiée.
4. **Hébergement Railway** — un service de plus dans le projet Railway unique `kairo`
   (`048a0378-…`, EU West, cf. CLAUDE.md « Stack et infra »), à l'image de `kairo-copilot` :
   `KAIRO_SUPABASE_URL` / `KAIRO_SUPABASE_ANON_KEY` posées en secret, jamais de service_role sur
   ce service non plus.
5. **Écriture** — `ajouter_wishlist` / `mettre_en_file` seulement une fois le transport HTTP et
   l'OAuth en place : en stdio local à un seul utilisateur, le risque d'un outil d'écriture est
   faible ; exposé publiquement, il doit passer par les mêmes gardes que l'app (RLS, quota,
   jamais d'offre écartée pour visa, jamais un verdict IA inventé — CLAUDE.md).
