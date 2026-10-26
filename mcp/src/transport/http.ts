/**
 * Transport Streamable HTTP — INTERFACE seulement (phase 1). Implémenté par le module A
 * (mcp/ARCHITECTURE.md § Module A), qui possède ce fichier et `src/transport/http/**`,
 * `src/auth/http/**`. Le reste du serveur ne dépend que de `serveHttp` et de ces options.
 */
import type { AuthResolver } from "../auth/principal.js";
import type { Engine } from "../core/engine.js";
import type { TransportBinding } from "./types.js";

export interface HttpServeOptions {
  engine: Engine;
  port: number;
  host?: string;
  /** URL publique du point MCP (ex. https://mcp.kairocareer.app/mcp) = `resource` RFC 8707/9728. */
  publicUrl: URL;
  /** Jeton porteur → compte (JWT Supabase vérifié par JWKS, audience = publicUrl). */
  resolveAuth: AuthResolver;
  /** Origines admises (en-tête Origin, protection DNS rebinding). */
  allowedOrigins: string[];
  /** Corps de requête max (octets). */
  maxBodyBytes?: number;
}

export async function serveHttp(_opts: HttpServeOptions): Promise<TransportBinding> {
  throw new Error("Transport HTTP non implémenté : phase 2A (mcp/ARCHITECTURE.md § Module A).");
}
