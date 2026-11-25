/**
 * Réglages communs des vues Kairo (MCP Apps, `io.modelcontextprotocol/ui`). Une vue est un fichier
 * de `src/capabilities/apps/` qui appelle `kairoApp({...})` ; son HTML vient de `src/apps/generated/`.
 */
import { type AppDefinition, type CachePolicy, defineApp } from "../core/capability.js";

/**
 * `_meta` posé sur chaque outil lié. Clé de la spec `ui.resourceUri` + l'alias plat déprécié
 * `"ui/resourceUri"` que `registerAppTool` du SDK ext-apps pose encore (normalisation des deux
 * formes, `src/server/index.ts`) pour les hôtes qui ne lisent que lui ; retiré « avant la GA ».
 * `visibility` explicite : l'outil reste au modèle ET à la vue (une vue rappelle `offre`, `echeances`).
 * ChatGPT (Apps SDK) lit le standard MCP Apps (`ui.resourceUri`, `text/html;profile=mcp-app`, pont
 * postMessage) ; `"openai/outputTemplate"` est son alias de compatibilité, posé pour ses anciens
 * clients (developers.openai.com/apps-sdk/mcp-apps-in-chatgpt, lu le 16/11). Claude l'ignore.
 */
export function appToolMeta(uri: string): Record<string, unknown> {
  return { ui: { resourceUri: uri, visibility: ["model", "app"] }, "ui/resourceUri": uri, "openai/outputTemplate": uri };
}

/**
 * Le HTML d'une vue ne contient AUCUNE donnée du compte (elles arrivent par `tool-result`) :
 * il peut se mettre en cache, partagé, une heure (spec 2026-07-28, SEP-2549).
 */
export const VIEW_CACHE: CachePolicy = { ttlMs: 60 * 60_000, scope: "public" };

/** Seule destination des liens d'une vue (`ui/open-link`) : la fiche de l'offre dans l'app (`client/format.ts`). */
export const VIEW_LINK_ORIGIN = "https://app.kairocareer.app";

/**
 * Alias propres à ChatGPT sur le contenu d'une vue (developers.openai.com/apps-sdk/reference, lu le 24/11) :
 * - `openai/widgetDomain` : origine dédiée, exigée au dépôt d'une app à vues, unique par app — l'hôte
 *   vérifié du serveur. Pas `ui.domain` : son format dépend de l'hôte (Claude calcule le sien) ;
 * - `openai/widgetCSP` : la même CSP vide en snake_case, plus `redirect_domains`, exigé pour les liens
 *   ouverts par l'hôte (sinon ChatGPT les bloque ou demande une confirmation) ;
 * - `openai/widgetDescription` : résumé lu par le modèle au chargement (évite qu'il redise la vue).
 */
export function openaiViewMeta(description: string): Record<string, unknown> {
  return {
    "openai/widgetDomain": "https://mcp.kairocareer.app",
    "openai/widgetCSP": { connect_domains: [], resource_domains: [], redirect_domains: [VIEW_LINK_ORIGIN] },
    "openai/widgetPrefersBorder": false,
    "openai/widgetDescription": description,
  };
}

export function kairoApp(def: {
  uri: `ui://kairo/${string}`;
  name: string;
  title: string;
  description: string;
  tools: string[];
  html: string;
}): AppDefinition {
  const { html, ...rest } = def;
  return defineApp({
    ...rest,
    html: async () => html,
    // Aucune connexion ni ressource externe : la vue lit le `structuredContent` de son outil.
    csp: { connectDomains: [], resourceDomains: [] },
    // La vue peint sa propre surface (tokens Kairo) : contrastes garantis quel que soit l'hôte.
    prefersBorder: false,
    resourceMeta: openaiViewMeta(def.description),
    cache: VIEW_CACHE,
    toolMeta: appToolMeta,
  });
}
