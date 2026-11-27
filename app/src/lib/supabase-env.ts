/**
 * Supabase est-il configuré (variables d'env présentes, serveur ET client) ? Ce drapeau vit à part
 * de `lib/supabase.ts` : importer ce dernier, même pour le seul drapeau, embarque supabase-js
 * (~58 Ko compressés) dans le JS de chaque écran du shell (chantier chargement, 27/11/2026 ; garde :
 * `__tests__/client-heavy-imports.test.mts`). Le client du navigateur, lui, se charge à la demande :
 * `(await import("@/lib/supabase")).getSupabase()`.
 */
export const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

/** Le client Supabase du navigateur, chargé au premier besoin (dépôt d'un fichier, export…). */
export async function browserSupabase() {
  return (await import("./supabase")).getSupabase();
}
