import { createClient } from "@supabase/supabase-js";
import type { KairoEnv } from "../../env.js";
import type { AuthContext } from "../principal.js";
import { readSession, writeSession } from "./session-store.js";

/**
 * Compte du transport stdio : la session écrite par `npm run login` (clé anon + jeton du
 * compte, jamais service_role — toute lecture passe par la RLS, docs/TENANCY.md). Même contrainte
 * que le client navigateur de l'app (`app/src/lib/supabase.ts`) : le code d'aujourd'hui (Ben,
 * local) est déjà celui de la version publique, où seul le résolveur change (jeton HTTP, 2A).
 */
export async function openStdioSession(env: KairoEnv): Promise<AuthContext> {
  const stored = readSession(env.sessionFile);
  if (!stored) {
    throw new Error(`Aucune session Kairo dans ${env.sessionFile}. Lance d'abord : npm run login --prefix mcp (voir mcp/README.md).`);
  }

  const client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const { data, error } = await client.auth.setSession({
    access_token: stored.accessToken,
    refresh_token: stored.refreshToken,
  });
  if (error || !data.user) {
    throw new Error(`Session Kairo invalide ou expirée (${error?.message ?? "compte absent"}). Relance npm run login --prefix mcp.`);
  }

  // Le SDK rafraîchit le jeton tout seul tant que le process tourne ; on réécrit le
  // refresh token à chaque rotation pour que le prochain démarrage n'ait pas à se reconnecter.
  client.auth.onAuthStateChange((_event, session) => {
    if (session?.access_token && session.refresh_token) {
      writeSession(env.sessionFile, { accessToken: session.access_token, refreshToken: session.refresh_token });
    }
  });

  return { principal: { userId: data.user.id, via: "stdio-session", scopes: [] }, db: client };
}
