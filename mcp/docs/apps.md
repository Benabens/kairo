# Module D — MCP Apps (vues dans la conversation)

> Phase 2 du serveur MCP v2 (`mcp/ARCHITECTURE.md` § 13 D). Session headless du 26/10/2026 : les choix
> ci-dessous ont été tranchés sans Ben, chacun avec sa raison.

## Ce qui est fait

Quatre vues `ui://kairo/…`, servies en `text/html;profile=mcp-app`, chacune liée à ses outils :

| Vue | Outils liés | Ce qu'elle montre | Ce qu'elle rappelle par l'hôte |
|---|---|---|---|
| `ui://kairo/offres` | `meilleures_offres`, `chercher` | rangées denses (note au palier, titre = lien vers la fiche de l'app, entreprise · lieu · type, raison, échéance J-n) | `offre` (« Détail » déplie la fiche courte sous la rangée) |
| `ui://kairo/echeances` | `echeances` | dates limites groupées par jour, jours restants du serveur | `echeances` (segment 7 · 14 · 30 j, mêmes filtres) |
| `ui://kairo/offre` | `offre` | fiche : titre, note 26 px, propriétés, actions, « Pourquoi ce score », éligibilité avec citations, annonce retirée, description en texte | — |
| `ui://kairo/pipeline` | `suivi` | une colonne par étape (barre 3 px des cartes), « offre indisponible » dite, filtre Toutes · Oui · Non · En attente | — |

Sans hôte compatible, rien ne change : chaque outil rend toujours son texte (`content`) et son
`structuredContent` (test `apps.test.mts` › « sans hôte compatible »).

Captures (fixtures de test, aucune donnée de compte) dans `docs/apps/` : `*-dark-1440.png`,
`*-dark-390.png`, `*-light-1440.png`, et `offres-detail-dark-1440.png` (fiche dépliée).

## Arborescence

```
src/capabilities/apps/{offres,echeances,offre,pipeline}.ts   une vue = un fichier (kairoApp)
src/capabilities/apps/apps.test.mts                          câblage moteur, deux ères
src/apps/define.ts            kairoApp() : CSP vide, prefersBorder:false, cache, _meta des outils liés
src/apps/page.ts              gabarit HTML autonome + CSP <meta> de défense en profondeur
src/apps/build.ts             esbuild : client → src/apps/generated/<vue>.ts   (npm run build:apps)
src/apps/generated/*.ts       HTML construit, VERSIONNÉ (ne pas éditer)
src/apps/client/              code navigateur (tsconfig DOM à part) :
    bridge.ts                 pont JSON-RPC postMessage (SEP-1865)
    shell.ts                  cycle de vie commun (poignée de main, thème, états, liens)
    dom.ts · format.ts · parts.ts · fiche.ts · types.ts · styles.css
    views/<vue>.ts            une entrée par vue
src/apps/fake-host.mts        hôte simulé (jsdom) pour les tests ; hors dist/
src/apps/render.test.mts      rendu des 4 vues sur la sortie RÉELLE des outils
src/apps/views.test.mts       bundles à jour, autonomes, sous budget
src/apps/format.test.mts      mise en forme pure
src/apps/preview.mts          aperçu navigateur (captures)
```

## Conformité à la spec (lue à la source, 26/10)

Sources : `github.com/modelcontextprotocol/ext-apps`, `specification/2026-01-26/apps.mdx` (stable) et
`specification/draft/apps.mdx`, `src/spec.types.ts`, `src/app.ts`, `src/server/index.ts`,
`src/constants.ts` ; paquet `@modelcontextprotocol/ext-apps` 2.0.3 (`LATEST_PROTOCOL_VERSION = "2026-01-26"`).

- **Extension** `io.modelcontextprotocol/ui`, réglages `{ mimeTypes: ["text/html;profile=mcp-app"] }` :
  publiée d'office par le moteur dès qu'une app existe (initialize legacy ET `server/discover`), testé.
- **Liaison outil → vue** : `_meta.ui.resourceUri` (clé de la spec) **et** l'alias plat déprécié
  `_meta["ui/resourceUri"]`. Le SDK officiel pose encore les deux (`registerAppTool` normalise les deux
  formes) et la spec dit que les hôtes doivent lire les deux jusqu'à la GA : on suit le SDK.
  `visibility: ["model", "app"]` explicite (défaut de la spec, mais une vue rappelle `offre` / `echeances`).
- **Ressource** : `resources/read` → `{ uri, mimeType: "text/html;profile=mcp-app", text, _meta.ui }`
  avec `csp: { connectDomains: [], resourceDomains: [] }` (vide explicite = défaut restrictif de la spec,
  lisible à l'audit) et `prefersBorder: false`. Le brouillon admet aussi `_meta.ui` sur l'entrée de
  `resources/list` (« préférer le contenu ») : le moteur ne le pose qu'au `read` — suffisant, voir demandes.
- **Pont** (`client/bridge.ts`, écrit à la main) : `ui/initialize` `{ appInfo, appCapabilities:
  { availableDisplayModes: ["inline","fullscreen"] }, protocolVersion: "2026-01-26" }` puis
  `ui/notifications/initialized` ; reçoit `tool-input`, `tool-input-partial` (ignoré : la spec interdit
  de s'y fier), `tool-result`, `tool-cancelled`, `host-context-changed` ; répond à `ui/resource-teardown`
  et `ping`, `-32601` au reste ; envoie `tools/call` (si `hostCapabilities.serverTools`), `ui/open-link`
  (si `openLinks`), `ui/request-display-mode` (si l'hôte liste `fullscreen`), `ui/notifications/size-changed`
  (même mesure que le SDK : hauteur `max-content`, largeur de la fenêtre, regroupée par image).
  Seuls les messages dont `event.source` est la fenêtre parente sont lus (testé).
- **Contexte d'hôte** : `theme` (clair / sombre, sombre si absent — défaut de Kairo), `--font-sans` /
  `--font-mono` et `styles.css.fonts` repris (police de l'hôte), `containerDimensions` (hauteur fixe →
  défilement interne ; `maxHeight`), `safeAreaInsets`, `timeZone` (jours restants dans le fuseau de la personne),
  `displayMode`.

## Décisions prises sans Ben

| Décision | Pourquoi | Réversible ? |
|---|---|---|
| Pont écrit à la main, pas le SDK `ext-apps` | le SDK embarque client MCP + Zod (~10× le poids d'une vue) ; le protocole tient en 250 lignes, formes recopiées de la source | oui (remplacer `bridge.ts`) |
| HTML construit par esbuild et **versionné** dans `src/apps/generated/` | `npm run build` reste `tsc` seul (rien à changer pour le stdio de Ben ni pour l'image du module A), pas d'esbuild en production ; un test échoue si le client a changé sans `npm run build:apps` | oui |
| `prefersBorder: false`, la vue peint sa propre surface (tokens Kairo) | les contrastes ≥ 4,5 de DESIGN.md ne se garantissent que sur un fond connu | oui (une ligne dans `define.ts`) |
| Couleurs Kairo, police de l'hôte (sinon police système) | identité de Kairo dans la conversation ; ni Inter ni Space Grotesk (brief) ; aucune police distante (CSP) | oui |
| Thème : celui de l'hôte, **sombre** s'il n'en dit rien | Kairo est sombre par défaut | oui |
| HTML des vues en cache **public** 1 h (moderne) | le HTML ne contient aucune donnée du compte (elles arrivent par `tool-result`) ; § 12 interdit `public` pour une donnée de compte, pas pour un gabarit | oui (`VIEW_CACHE`) |
| CSP `<meta>` dans la page en plus de celle de l'hôte | défense en profondeur si un hôte applique mal `ui.csp` ; elle ne peut que restreindre (`font-src https: data:` laissé pour les polices fournies par l'hôte) | oui (`page.ts`) |
| Lien d'offre = vrai `<a href="https://app.kairocareer.app/offres/<id>">`, ouvert par `ui/open-link` | règle « une offre cliquable = un vrai lien » ; sans `openLinks`, le lien natif prend le relais | — |
| Vues en lecture seule (aucune écriture, aucun glisser-déposer au Pipeline) | les outils d'écriture sont au module B, avec confirmation par élicitation ; une vue qui écrit contournerait cette confirmation | à revoir en phase 3 |
| `tool-input-partial` ignoré | la spec interdit de s'y fier ; l'attente montre un squelette | — |

## Mesures

Poids de chaque vue (HTML complet, CSS + JS en ligne, minifiés ; CSS commun 12,2 Ko) :

| Vue | Octets | gzip | dont JS |
|---|---|---|---|
| offres | 28,8 Ko | 10,2 Ko | 15,9 Ko |
| offre | 26,0 Ko | 9,2 Ko | 13,2 Ko |
| echeances | 24,7 Ko | 8,6 Ko | 11,9 Ko |
| pipeline | 24,5 Ko | 8,5 Ko | 11,6 Ko |

Budget tenu par `views.test.mts` : < 40 Ko brut, < 12 Ko gzip par vue. Aucune erreur console sur les
13 captures (Chromium, 1440 et 390 px, sombre et clair). Tests du module : 15 de rendu (jsdom, hôte
simulé relayant les `tools/call` au vrai moteur sur les fixtures), 10 de bundle, 4 de format, 8 de câblage
(legacy par le client du SDK, moderne par enveloppe). `npm run verify` : 130 tests, vert.

Sécurité vérifiée par test : aucun HTML d'annonce inséré (titre `<img onerror>`, raison `<script>` →
texte), lien d'annonce `javascript:` refusé, lien de fiche seulement pour un vrai UUID, aucune API réseau
(`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`) ni `innerHTML` dans les bundles,
aucun id brut dans le texte affiché.

## Fichiers partagés touchés (pour l'intégrateur de phase 3)

- `package.json` : devDependencies `esbuild` (build des vues, autorisé par le brief) et `jsdom` +
  `@types/jsdom` (test de rendu, nommé par le brief) ; scripts `build:apps` (nouveau) et `typecheck`
  (+ `tsc -p src/apps/client/tsconfig.json`). Lock : à refaire par `npm install` en phase 3.
- `tsconfig.json`, `tsconfig.test.json` : `exclude` + `"src/apps/client/**"` (code navigateur, vérifié
  par son propre tsconfig DOM).
- `src/core/registry.test.mts` (une ligne) : le test du socle exigeait « 0 app » (état de la phase 1) ;
  il ne compte plus les apps. B et C toucheront la même ligne (outils, ressources) : conflit trivial.
- `src/capabilities/apps/.gitkeep` supprimé.

## Demandes au socle (phase 3)

1. `listedResources()` : poser aussi `_meta.ui` (csp, prefersBorder) sur l'entrée de `resources/list`
   (brouillon de la spec : les hôtes peuvent relire la sécurité à la connexion sans lire la ressource).
2. `AppDefinition` : accepter `permissions`, `domain` et `csp.frameDomains` / `baseUriDomains` (champs de
   `UIResourceMeta`) — inutiles aux vues actuelles.
3. Option : ne publier `_meta.ui` sur les outils qu'aux clients qui ont déclaré l'extension (la spec dit
   SHOULD) ; aujourd'hui la liaison est statique (`buildRegistry`), sans effet chez un client qui l'ignore.
4. `registry.test.mts` : ne plus figer le nombre de capacités (voir plus haut).

## Ce que Ben / Cowork doivent faire

Rien en prod (aucune migration, aucun déploiement). Pour voir les vues : `cd mcp && npx tsx
src/apps/preview.mts /tmp/kairo-apps-preview` puis ouvrir `/tmp/kairo-apps-preview/offres-dark.html`.
Vrai test (phase 3) : Claude Desktop / claude.ai avec le serveur, demander « mes meilleures offres »,
« mes échéances », « où en sont mes candidatures » — vérifier l'affichage, « Détail », le segment 7 · 14 · 30 j
et l'ouverture d'une fiche dans l'app.

Modifier une vue : éditer `src/apps/client/…`, puis `npm run build:apps` (sinon `views.test.mts` échoue).
