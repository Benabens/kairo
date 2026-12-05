/**
 * Interrupteurs côté serveur (migration 236, docs/SWITCHES.md) : `kairo_switches()` lue avec la
 * clé publique, sans session (la fonction est ouverte à anon), une fois par minute et par
 * instance au plus. Allumé si la base ne répond pas ou si la 236 n'est pas appliquée.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createSwitchReader, SWITCH_OFF_MESSAGE, type SwitchName } from "./switches-core";

export { SWITCH_OFF_MESSAGE, type SwitchName };

const reader = createSwitchReader({
  fetch: async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return {};
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "X-Client-Info": "kairo-app-switches" } },
    });
    const { data, error } = await client.rpc("kairo_switches");
    if (error) throw error;
    return data;
  },
});

export const switchOn = (name: SwitchName): Promise<boolean> => reader.isOn(name);
export const allSwitches = () => reader.all();
