import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { KairoEnv } from "./env.js";
import { readSession, writeSession } from "./session-store.js";

/**
 * Client Supabase du serveur MCP : clé anon seulement, jamais service_role — toute lecture
 * passe par la session de l'utilisateur, donc par la RLS (docs/TENANCY.md). C'est la même
 * contrainte que le client navigateur de l'app (`app/src/lib/supabase.ts`), pour que le code
 * d'aujourd'hui (Ben, local) soit déjà celui de la version publique (OAuth par compte).
 */
export async function createUserClient(env: KairoEnv): Promise<SupabaseClient> {
  const stored = readSession(env.sessionFile);
  if (!stored) {
    throw new Error(
      `Aucune session Kairo dans ${env.sessionFile}. Lance d'abord : npm run login --prefix mcp (voir mcp/README.md).`,
    );
  }

  const client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const { error } = await client.auth.setSession({
    access_token: stored.accessToken,
    refresh_token: stored.refreshToken,
  });
  if (error) {
    throw new Error(`Session Kairo invalide ou expirée (${error.message}). Relance npm run login --prefix mcp.`);
  }

  // Le SDK rafraîchit le jeton tout seul tant que le process tourne ; on réécrit le
  // refresh token à chaque rotation pour que le prochain démarrage n'ait pas à se reconnecter.
  client.auth.onAuthStateChange((_event, session) => {
    if (session?.access_token && session.refresh_token) {
      writeSession(env.sessionFile, { accessToken: session.access_token, refreshToken: session.refresh_token });
    }
  });

  return client;
}
