/**
 * Réglage du compte « écritures sans confirmation » (`mcp_preference`, migration 220), lu sous la
 * RLS du compte (jamais écrit ici : la base le refuse à un jeton OAuth MCP, il se règle dans l'app).
 *
 * Prudence d'abord : absence de ligne, compte sans abonnement (politique `paywall` : rien n'est lu),
 * table absente (base sans la 220) ou erreur de lecture → CONFIRMER. Cache ≤ 60 s par compte :
 * un changement dans l'app vaut au plus tard une minute après (core/confirmation.ts § cache).
 */
import type { AuthContext } from "../auth/principal.js";
import type { Logger } from "../observability/logger.js";

export const PREFERENCE_TTL_MS = 60_000;
const MAX_ENTRIES = 10_000;

/** Vrai = confirmer chaque écriture (défaut sûr). */
export type ConfirmWritesReader = (auth: AuthContext) => Promise<boolean>;

export function confirmWritesReader(opts: { ttlMs?: number; now?: () => number; log?: Logger } = {}): ConfirmWritesReader {
  const ttl = Math.min(opts.ttlMs ?? PREFERENCE_TTL_MS, PREFERENCE_TTL_MS);
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { value: boolean; exp: number }>();

  async function read(auth: AuthContext): Promise<boolean> {
    try {
      const { data, error } = await auth.db.from("mcp_preference").select("confirm_writes").maybeSingle();
      if (error) {
        // PGRST205 = base sans la 220 : normal jusqu'à son application, pas une alerte.
        if (error.code !== "PGRST205") opts.log?.warn("réglage MCP illisible : confirmation gardée", { code: error.code });
        return true;
      }
      return (data as { confirm_writes?: unknown } | null)?.confirm_writes !== false;
    } catch {
      return true;
    }
  }

  return async (auth) => {
    const key = auth.principal.userId;
    const t = now();
    const hit = cache.get(key);
    if (hit && hit.exp > t) return hit.value;
    const value = await read(auth);
    if (cache.size >= MAX_ENTRIES) {
      for (const [k, e] of cache) if (e.exp <= t) cache.delete(k);
      if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
    }
    cache.set(key, { value, exp: t + ttl });
    return value;
  };
}
