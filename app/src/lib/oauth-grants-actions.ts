"use server";

/**
 * Réglages › Applications connectées : les clients OAuth (serveur MCP de Kairo) que la personne a
 * autorisés, et leur révocation (lib/oauth-consent.ts). Client de la session (cookies). Révoquer
 * est toujours permis, abonnement ou non ; Supabase ferme alors les sessions du client et ses
 * jetons de renouvellement (un jeton d'accès déjà émis vit au plus jusqu'à son échéance, 1 h).
 */
import {
  MCP_PREF_NOT_SAVED,
  readMcpPreference,
  writeMcpPreference,
  type McpPreferenceState,
  type McpPreferenceWrite,
} from "./mcp-preference";
import {
  listConnectedApps,
  revokeConnectedApp,
  type ConnectedAppsState,
} from "./oauth-consent";
import { supabaseConfigured } from "./supabase-env";
import { createServerSupabase } from "./supabase-server";

const DEMO_APPS: ConnectedAppsState = {
  ok: true,
  apps: [
    {
      clientId: "9f0c1e1a-3b8e-4f7a-9d55-0c8f2b6a1e11",
      name: "Claude Code",
      initial: "C",
      logo: null,
      site: "claude.com",
      grantedAt: "2026-10-26T09:12:00Z",
      scopes: [],
    },
  ],
};

export async function fetchConnectedApps(): Promise<ConnectedAppsState> {
  if (!supabaseConfigured) return DEMO_APPS;
  try {
    return await listConnectedApps(await createServerSupabase());
  } catch {
    return { ok: false, error: "Liste des applications illisible pour l'instant." };
  }
}

export async function revokeConnectedAppAction(clientId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabaseConfigured) return { ok: true };
  try {
    return await revokeConnectedApp(await createServerSupabase(), String(clientId));
  } catch {
    return { ok: false, error: "Révocation impossible pour l'instant. Réessaie dans un instant." };
  }
}

/** « Laisser l'assistant écrire sans me demander » (lib/mcp-preference.ts). Mode fixtures : le défaut. */
export async function fetchMcpPreference(): Promise<McpPreferenceState> {
  if (!supabaseConfigured) return { kind: "ok", confirmWrites: true };
  try {
    return await readMcpPreference(await createServerSupabase());
  } catch {
    return { kind: "error" };
  }
}

export async function setMcpConfirmWritesAction(confirmWrites: boolean): Promise<McpPreferenceWrite> {
  if (typeof confirmWrites !== "boolean") return { ok: false, error: MCP_PREF_NOT_SAVED };
  if (!supabaseConfigured) return { ok: true };
  try {
    const sb = await createServerSupabase();
    const { data } = await sb.auth.getClaims().catch(() => ({ data: null }));
    const userId = data?.claims?.sub;
    if (typeof userId !== "string") return { ok: false, error: MCP_PREF_NOT_SAVED };
    return await writeMcpPreference(sb, userId, confirmWrites);
  } catch {
    return { ok: false, error: MCP_PREF_NOT_SAVED };
  }
}
