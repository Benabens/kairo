/**
 * Reconnaître une écriture du compte à sa requête (lib/screen-cache.ts) : une action serveur, une
 * route `/api/*` qui n'est pas un GET, une écriture Supabase du navigateur. Module pur, testé seul.
 */

/**
 * La requête est-elle une écriture du compte ? (Les lectures `/lecture/*`, l'audience Vercel, la
 * session Supabase, le rapport d'erreur `/api/client-error` : non.)
 */
export function isAccountWrite(input: RequestInfo | URL, init: RequestInit | undefined, origin: string, supabaseUrl: string | undefined): boolean {
  const request = input instanceof Request ? input : null;
  const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  const url = new URL(request?.url ?? String(input), origin);
  if (url.origin === origin) {
    // Une action serveur : un POST vers la page, marqué de l'en-tête `Next-Action`.
    const headers = new Headers(init?.headers ?? request?.headers);
    return headers.has("next-action") || (url.pathname.startsWith("/api/") && url.pathname !== "/api/client-error");
  }
  if (supabaseUrl && url.origin === new URL(supabaseUrl).origin) {
    return url.pathname.startsWith("/rest/v1/") || url.pathname.startsWith("/storage/v1/");
  }
  return false;
}
