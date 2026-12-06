/**
 * Vue lecture seule (« voir l'app comme ce compte ») — règles pures, partagées par le middleware,
 * le client Supabase du serveur et la page /admin. La garantie est en base (migration 241,
 * docs/adr/0006) : l'en-tête `x-kairo-view-as` n'a d'effet que sur un jeton du propriétaire, et la
 * transaction passe alors en lecture seule. Ici : le cookie qui porte la vue, et le refus des
 * écritures par le middleware (deuxième barrière, message clair).
 */

export const VIEW_AS_HEADER = "x-kairo-view-as";
/** En HTTPS, préfixe `__Host-` : ni domaine ni sous-domaine ne peut poser ce cookie à la place de l'app. */
export const VIEW_AS_COOKIE_SECURE = "__Host-kairo-view-as";
/** En local (http://127.0.0.1), le navigateur refuserait un cookie `__Host-`. */
export const VIEW_AS_COOKIE_LOCAL = "kairo-view-as";
export const VIEW_AS_STOP_PATH = "/admin/vue/quitter";
/** Une vue se referme seule au bout de 30 minutes. */
export const VIEW_AS_MAX_AGE_S = 30 * 60;
export const READ_ONLY_MESSAGE = "Vue lecture seule : rien n’est enregistré.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ViewAs {
  userId: string;
  email: string;
}

export function viewAsCookieName(secure: boolean): string {
  return secure ? VIEW_AS_COOKIE_SECURE : VIEW_AS_COOKIE_LOCAL;
}

/** HTTPS d'après la requête : `x-forwarded-proto` (Vercel), sinon tout hôte non local. */
export function secureRequest(proto: string | null | undefined, host: string | null | undefined): boolean {
  const first = proto?.split(",")[0]?.trim().toLowerCase();
  if (first) return first === "https";
  const name = (host ?? "").toLowerCase();
  return !(name.startsWith("localhost") || name.startsWith("127.0.0.1") || name.startsWith("[::1]"));
}

export function encodeViewAs(view: ViewAs): string {
  return `${view.userId}|${encodeURIComponent(view.email)}`;
}

/** Le cookie lu : identifiant bien formé (minuscules, comme la base l'exige) et adresse, ou `null`. */
export function parseViewAs(raw: string | null | undefined): ViewAs | null {
  if (!raw) return null;
  const bar = raw.indexOf("|");
  const userId = bar < 0 ? raw : raw.slice(0, bar);
  if (!UUID.test(userId)) return null;
  let email = "";
  if (bar >= 0) {
    try {
      email = decodeURIComponent(raw.slice(bar + 1)).slice(0, 320);
    } catch {
      email = "";
    }
  }
  return { userId, email };
}

/** La page d'administration : elle garde toujours l'identité du propriétaire, vue ouverte ou non. */
export function adminPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/");
}

/** Routes qui agiraient hors de la base au nom du propriétaire (Google, Stripe) ou qui
 *  emporteraient les données du compte : fermées pendant la vue, même en lecture. */
const VIEW_AS_CLOSED_PREFIXES = ["/api/mail/google", "/api/billing", "/api/account"];

/**
 * Ce que le middleware fait d'une requête pendant une vue : lire passe (la base garde la lecture
 * seule), tout le reste est refusé — actions serveur, routes d'écriture — sauf /admin (dont la
 * sortie de la vue, `VIEW_AS_STOP_PATH`).
 */
export function viewAsVerdict(input: { method: string; path: string }): "pass" | "refuse" {
  // La déconnexion n'écrit rien en base et referme aussi la vue (cookie effacé).
  if (adminPath(input.path) || input.path === "/auth/signout") return "pass";
  if (VIEW_AS_CLOSED_PREFIXES.some((p) => input.path === p || input.path.startsWith(`${p}/`))) return "refuse";
  if (input.method === "GET" || input.method === "HEAD") return "pass";
  return "refuse";
}

/**
 * Les claims que le serveur de l'app voit pendant la vue : ceux du compte visé pour `sub` et
 * `email` (les pages lisent leur compte dans le jeton), le reste inchangé. À n'appliquer QUE
 * pour un jeton du propriétaire, vérifié en base.
 */
export function viewedClaims<T extends Record<string, unknown>>(claims: T, view: ViewAs): T {
  return { ...claims, sub: view.userId, email: view.email, user_metadata: {}, kairo_view_as: true };
}
