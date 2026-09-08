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

/** Hôtes considérés locaux — seul contexte où le bypass est acceptable. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

/** Vrai si l'en-tête Host désigne la machine elle-même (port ignoré). */
export function isLocalHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const name = host.trim().toLowerCase().replace(/:\d+$/, "");
  return LOCAL_HOSTS.has(name) || name.endsWith(".localhost");
}

/**
 * Vrai uniquement hors production ET `DEV_SKIP_AUTH === "true"` ET, quand
 * l'hôte de la requête est fourni, s'il est local.
 *
 * Deuxième ligne de défense : le garde-fou `NODE_ENV` protège la prod, mais un
 * `npm run dev` exposé (tunnel ngrok, IP LAN, démo réseau) ouvrait l'app
 * entière. Un Host non local (ou absent) désarme le bypass — l'auth normale
 * reprend la main. Passer `host` partout où la requête est connue.
 */
export function devAuthEnabled(host?: string | null): boolean {
  if (process.env.NODE_ENV === "production") return false; // garde-fou prod
  if (process.env.DEV_SKIP_AUTH !== "true") return false;
  if (host !== undefined && !isLocalHost(host)) return false; // garde-fou réseau
  return true;
}
