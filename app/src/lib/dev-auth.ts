/**
 * Bypass d'authentification — DÉVELOPPEMENT LOCAL UNIQUEMENT.
 *
 * Confort de dev : voir le dashboard sans se reconnecter par magic-link à chaque
 * fois. N'affaiblit JAMAIS la prod — le garde-fou est le `NODE_ENV` :
 * `process.env.NODE_ENV === "production"` (posé par Vercel/`next build`) rend le
 * bypass impossible, même si `DEV_SKIP_AUTH=true` traînait dans l'environnement.
 *
 * Le flag est lu CÔTÉ SERVEUR seulement (variable non `NEXT_PUBLIC_`). Dans un
 * bundle client, `process.env.DEV_SKIP_AUTH` est indéfini → `devAuthEnabled()`
 * renvoie `false` : pas de divergence serveur/client dangereuse.
 */

/** Utilisateur fictif stable fourni au code qui attend une session en mode bypass. */
export const DEV_USER = {
  id: "de000000-0000-4000-8000-000000000000",
  email: "dev@kairo.local",
} as const;

/**
 * Vrai uniquement hors production ET quand `DEV_SKIP_AUTH === "true"`.
 * En production, retourne toujours `false` (garde-fou dur).
 */
export function devAuthEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false; // garde-fou prod
  return process.env.DEV_SKIP_AUTH === "true";
}
