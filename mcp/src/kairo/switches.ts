/**
 * Interrupteur « mcp_write » (migration 236, docs/SWITCHES.md) : coupé, aucun outil d'écriture ne
 * s'exécute (la lecture reste ouverte). `kairo_switches()` est ouverte à tous les rôles : lue avec
 * le client du compte qui appelle, une fois par minute pour tout le serveur (la valeur est la même
 * pour tous). Base injoignable ou 236 absente : allumé (nouvel essai au bout de 10 s) — une panne
 * ne coupe rien, seule une valeur `false` écrite par `kairo_switch_set` coupe.
 */
import type { AuthContext } from "../auth/principal.js";

export const SWITCH_TTL_MS = 60_000;
export const SWITCH_RETRY_MS = 10_000;

export const MCP_WRITE_OFF =
  "Les modifications depuis ton assistant sont momentanément en pause. La lecture reste possible ; réessaie un peu plus tard.";

/** Vrai = les écritures sont permises. Ne jette jamais. */
export type WritesEnabledReader = (auth: AuthContext) => Promise<boolean>;

export function writesEnabledReader(opts: { now?: () => number } = {}): WritesEnabledReader {
  const now = opts.now ?? Date.now;
  let value = true;
  let exp = 0;
  return async (auth) => {
    const t = now();
    if (t < exp) return value;
    try {
      const { data, error } = await auth.db.rpc("kairo_switches");
      if (error) throw error;
      value = (data as { mcp_write?: unknown } | null)?.mcp_write !== false;
      exp = t + SWITCH_TTL_MS;
    } catch {
      value = true;
      exp = t + SWITCH_RETRY_MS;
    }
    return value;
  };
}
