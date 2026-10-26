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
 */
export function appToolMeta(uri: string): Record<string, unknown> {
  return { ui: { resourceUri: uri, visibility: ["model", "app"] }, "ui/resourceUri": uri };
}

/**
 * Le HTML d'une vue ne contient AUCUNE donnée du compte (elles arrivent par `tool-result`) :
 * il peut se mettre en cache, partagé, une heure (spec 2026-07-28, SEP-2549).
 */
export const VIEW_CACHE: CachePolicy = { ttlMs: 60 * 60_000, scope: "public" };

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
    cache: VIEW_CACHE,
    toolMeta: appToolMeta,
  });
}
