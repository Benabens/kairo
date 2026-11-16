/**
 * Réglage du serveur MCP par compte : `public.mcp_preference` (une ligne par compte, migration du
 * chantier `mcp-solo`). `confirm_writes` vrai = Kairo demande la confirmation de chaque écriture de
 * l'assistant (comportement historique) ; faux = l'assistant écrit seul, chaque écriture reste
 * annulable 7 jours avec `annuler`. Le serveur MCP lit la même ligne.
 *
 * Règles :
 * - pas de ligne = confirmation demandée (le défaut de la colonne, jamais l'inverse) ;
 * - table absente (migration pas encore appliquée) : le réglage n'existe pas encore — l'écran le
 *   masque, sans erreur ;
 * - client du compte injecté (cookies) : la RLS ne rend et n'écrit que sa ligne.
 *
 * Module PUR (aucun import serveur) : l'action serveur et les tests s'en servent.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const MCP_PREFERENCE_TABLE = "mcp_preference";

export type McpPreferenceState =
  /** La table n'existe pas encore : rien à montrer. */
  | { kind: "missing" }
  /** Lecture impossible pour l'instant (réseau, droits) : l'interrupteur reste inactif. */
  | { kind: "error" }
  | { kind: "ok"; confirmWrites: boolean };

export type McpPreferenceWrite = { ok: true } | { ok: false; error: string; missing?: boolean };

export const MCP_PREF_UNAVAILABLE = "Réglage illisible pour l'instant.";
export const MCP_PREF_NOT_SAVED = "Réglage non enregistré. Réessaie dans un instant.";
export const MCP_PREF_NO_ACCESS = "Ce réglage est réservé aux comptes abonnés.";

type PgError = { code?: string | null; message?: string | null };

function isMissingTable(error: PgError): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || /could not find the table/i.test(error.message ?? "");
}

/** Jamais bloquant : une panne rend `error`, une table absente `missing`, une ligne absente le défaut. */
export async function readMcpPreference(sb: Pick<SupabaseClient, "from">): Promise<McpPreferenceState> {
  try {
    const { data, error } = await sb.from(MCP_PREFERENCE_TABLE).select("confirm_writes").limit(1);
    if (error) return isMissingTable(error) ? { kind: "missing" } : { kind: "error" };
    const row = (data as { confirm_writes?: unknown }[] | null)?.[0];
    // Seul un FAUX explicite dispense de confirmer : null, absent ou inattendu = confirmation.
    return { kind: "ok", confirmWrites: row?.confirm_writes !== false };
  } catch {
    return { kind: "error" };
  }
}

/** Crée ou remplace la ligne du compte. `userId` = le compte de la session (la RLS le revérifie). */
export async function writeMcpPreference(
  sb: Pick<SupabaseClient, "from">,
  userId: string,
  confirmWrites: boolean,
): Promise<McpPreferenceWrite> {
  if (!userId) return { ok: false, error: MCP_PREF_NOT_SAVED };
  if (typeof confirmWrites !== "boolean") return { ok: false, error: MCP_PREF_NOT_SAVED };
  try {
    const { error } = await sb
      .from(MCP_PREFERENCE_TABLE)
      .upsert({ user_id: userId, confirm_writes: confirmWrites, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (!error) return { ok: true };
    if (isMissingTable(error)) return { ok: false, error: MCP_PREF_NOT_SAVED, missing: true };
    // 42501 : la RLS refuse (politique `paywall` d'un compte sans abonnement).
    return { ok: false, error: error.code === "42501" ? MCP_PREF_NO_ACCESS : MCP_PREF_NOT_SAVED };
  } catch {
    return { ok: false, error: MCP_PREF_NOT_SAVED };
  }
}
