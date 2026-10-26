/**
 * Entrée de TEST pour la suite de conformance officielle (`@modelcontextprotocol/conformance`) :
 * le serveur HTTP réel sur le banc (faux Supabase, registre réel), SANS jeton (la suite ne sait
 * pas en présenter). Jamais déployé, jamais construit (`.mts`, hors `tsconfig.json`).
 *
 *   npx --prefix mcp tsx mcp/src/conformance/serve-suite.mts [port]       (défaut 3939)
 *   npx @modelcontextprotocol/conformance server --url http://127.0.0.1:3939/mcp
 *
 * Mode d'emploi et résultats : mcp/docs/conformance.md.
 */
import { startBancHttp } from "./_http.mjs";

const port = Number(process.argv[2] ?? process.env.PORT ?? 3939);
const srv = await startBancHttp({ mode: "ouvert", port });
console.error(`banc de conformance : ${srv.url} (Ctrl+C pour arrêter)`);
const stop = () => void srv.close().then(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
