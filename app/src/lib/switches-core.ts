/**
 * Interrupteurs (migration 236, docs/SWITCHES.md) — le cœur, sans Supabase : lecture,
 * cache de 60 s, repli « allumé » si la base ne répond pas. `switches.ts` le branche
 * sur la fonction `kairo_switches()`.
 */

export const SWITCH_NAMES = ["scan", "ai_scoring", "gmail_sync", "mcp_write", "signups"] as const;
export type SwitchName = (typeof SWITCH_NAMES)[number];
export type Switches = Record<SwitchName, boolean>;

/** Une coupure voulue prend effet en une minute au plus ; une panne se relit au bout de 10 s. */
export const SWITCH_TTL_MS = 60_000;
export const SWITCH_RETRY_MS = 10_000;

/** Ce que voit la personne quand une fonction est coupée : calme, sans jargon. */
export const SWITCH_OFF_MESSAGE: Record<SwitchName, string> = {
  scan: "La recherche de nouvelles offres est momentanément en pause. Réessaie un peu plus tard.",
  ai_scoring: "La notation par l'IA est momentanément en pause. Tes offres seront notées à la reprise.",
  gmail_sync: "La synchronisation avec Gmail est momentanément en pause. Réessaie un peu plus tard.",
  mcp_write: "Les modifications depuis ton assistant sont momentanément en pause. La lecture reste possible.",
  signups: "Les inscriptions sont momentanément fermées. Réessaie un peu plus tard.",
};

const ALL_ON: Switches = { scan: true, ai_scoring: true, gmail_sync: true, mcp_write: true, signups: true };

/** Un interrupteur absent ou illisible est allumé : seule une valeur `false` explicite coupe. */
export function parseSwitches(raw: unknown): Switches {
  const out = { ...ALL_ON };
  if (!raw || typeof raw !== "object") return out;
  for (const name of SWITCH_NAMES) {
    if ((raw as Record<string, unknown>)[name] === false) out[name] = false;
  }
  return out;
}

export function createSwitchReader(deps: { fetch: () => Promise<unknown>; now?: () => number }) {
  const now = deps.now ?? Date.now;
  let value: Switches | null = null;
  let until = 0;
  let pending: Promise<Switches> | null = null;

  async function read(): Promise<Switches> {
    if (value && now() < until) return value;
    if (pending) return pending;
    pending = (async () => {
      try {
        value = parseSwitches(await deps.fetch());
        until = now() + SWITCH_TTL_MS;
      } catch {
        value = { ...ALL_ON };
        until = now() + SWITCH_RETRY_MS;
      } finally {
        pending = null;
      }
      return value;
    })();
    return pending;
  }

  return {
    all: read,
    isOn: async (name: SwitchName) => (await read())[name],
  };
}
