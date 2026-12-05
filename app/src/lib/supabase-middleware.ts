/**
 * `updateSession` — garde d'auth du middleware, pattern officiel @supabase/ssr.
 *
 * Points clés :
 * - `getClaims()` (et non `getUser()`) : vérification locale signature + exp,
 *   SANS contrôle d'`iat` → tolérante au décalage d'horloge (clock skew) entre
 *   Vercel (UTC) et Supabase. C'est le contrôle recommandé par la doc.
 *   `getClaims()` passe par `getSession()`, qui RAFRAÎCHIT un access token
 *   expiré avec le refresh token ; les nouveaux cookies sont réécrits sur la
 *   requête (pour le rendu serveur qui suit) ET sur la réponse (navigateur).
 * - Toute erreur d'auth (token illisible, expiré, réseau…) est ATTRAPÉE : on
 *   considère l'utilisateur déconnecté, jamais d'exception non gérée → jamais
 *   de 500. Les routes publiques restent accessibles même cookie corrompu.
 * - On ne PURGE les cookies que sur une erreur DÉFINITIVE (refresh token
 *   invalide ou déjà utilisé, JWT illisible). Une erreur transitoire (réseau,
 *   5xx) redirige vers /login SANS toucher aux cookies : la session survit et
 *   la prochaine requête la rafraîchit. Purger sur une panne réseau, c'était
 *   perdre une session valide — plus jamais.
 */
import { campaignSearch } from "./attribution";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { mayEnter, ownerEmail, signupOpen } from "./access";
import {
  isPublicPath,
  isTransientAuthError,
  purgeSupabaseCookies,
  redirectTo,
} from "./auth-guard";
import { devAuthEnabled } from "./dev-auth";
import { CONSENT_PATH, CONSENT_RETURN_COOKIE, CONSENT_RETURN_MAX_AGE_S, afterLoginPath, consentReturnPath } from "./oauth-consent";
import { PAYWALL_PATH, SUBSCRIPTION_REQUIRED, accessFrom, paywallEnabled, paywallExempt, paywallVerdict } from "./paywall";
import { READ_ONLY_MESSAGE, VIEW_AS_HEADER, adminPath, parseViewAs, secureRequest, viewAsCookieName, viewAsVerdict } from "./view-as-core";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const SESSION_COOKIE_PREFIX = "sb-";

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  // Bypass dev local (DEV_SKIP_AUTH) : laisse passer TOUTES les routes sans
  // exiger de session. Impossible en production, et uniquement si la requête
  // vient d'un hôte local (cf. devAuthEnabled) : exposé sur le réseau, l'auth
  // normale s'applique.
  if (devAuthEnabled(request.headers.get("host"))) return NextResponse.next({ request });

  // Sans config Supabase (mode démo/fixtures), il n'y a rien à protéger.
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return NextResponse.next({ request });

  const path = request.nextUrl.pathname;

  // Les routes /auth/* (callbacks magic link et Google, purge) gèrent
  // elles-mêmes leurs cookies : on ne les rafraîchit pas ici pour ne pas
  // ré-poser un token qu'une route de déconnexion vient de supprimer.
  if (path.startsWith("/auth/")) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  // Vue lecture seule (migration 241, docs/adr/0006) : l'en-tête n'a d'effet en base que sur un
  // jeton du propriétaire ; pour tout autre compte, il est ignoré. /admin garde le propriétaire.
  const secure = secureRequest(request.headers.get("x-forwarded-proto"), request.headers.get("host"));
  const view = parseViewAs(request.cookies.get(viewAsCookieName(secure))?.value);
  const viewing = view && !adminPath(path) ? view : null;
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    ...(viewing ? { global: { headers: { [VIEW_AS_HEADER]: viewing.userId } } } : {}),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT : rien entre createServerClient et getClaims (recommandation SSR).
  let email: string | null = null;
  let userId: string | null = null;
  let authError: unknown = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) authError = error;
    else {
      const claims = data?.claims as { email?: unknown; sub?: unknown } | undefined;
      email = typeof claims?.email === "string" ? claims.email.toLowerCase() : null;
      userId = typeof claims?.sub === "string" ? claims.sub : null;
    }
  } catch (err) {
    // Token illisible / réseau / clock skew extrême → traité comme déconnecté.
    authError = err ?? new Error("auth failure");
  }

  const isAuthed = email !== null;
  const isPublic = isPublicPath(path);
  const hadSessionCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith(SESSION_COOKIE_PREFIX));
  const transient = authError !== null && isTransientAuthError(authError);
  // Purge seulement si un cookie de session était là ET que l'erreur est
  // définitive : le jeton est réellement mort, le garder ne servirait qu'à
  // répéter l'échec.
  const definitiveFailure = authError !== null && hadSessionCookie && !transient;

  // Inscriptions fermées (KAIRO_SIGNUP_OPEN faux, le défaut) : une session dont
  // l'adresse n'est pas celle du propriétaire est purgée (le trigger DB bloque déjà
  // la création du compte, et les callbacks déconnectent avant d'arriver ici).
  // Ouvertes : tout compte entre — ce qu'il voit, c'est la RLS qui le décide.
  if (isAuthed && !signupOpen() && ownerEmail() && !mayEnter(email)) {
    return redirectTo(request, "/login", { search: "?error=forbidden", purge: true });
  }

  if (!isAuthed && !isPublic) {
    if (transient) {
      // Supabase injoignable : la session n'est pas morte, on garde les
      // cookies et on l'explique. Un rechargement plus tard rentre.
      return redirectTo(request, "/login", { search: "?error=network" });
    }
    // Protégé sans session valide → login. On purge si un cookie de session
    // était présent mais définitivement invalide (refresh token révoqué,
    // token corrompu). Sans cookie du tout : simple visite anonyme.
    const toLogin = redirectTo(request, "/login", {
      // Un lien de campagne (utm, ref) sur une page de l'app garde sa source jusqu'à /login.
      search: definitiveFailure ? "?error=session" : campaignSearch(request.nextUrl.searchParams),
      purge: definitiveFailure,
    });
    // Consentement OAuth du serveur MCP : on y revient après la connexion (callbacks /auth/*).
    const back = path === CONSENT_PATH ? consentReturnPath(`${path}${request.nextUrl.search}`) : null;
    if (back) {
      toLogin.cookies.set(CONSENT_RETURN_COOKIE, back, {
        httpOnly: true,
        secure: request.nextUrl.protocol === "https:",
        sameSite: "lax",
        path: "/",
        maxAge: CONSENT_RETURN_MAX_AGE_S,
      });
    }
    return toLogin;
  }

  // Pendant une vue, rien ne s'écrit : la base refuserait de toute façon (transaction en lecture
  // seule) ; ici, une réponse claire au lieu d'une erreur. Un cookie posé par un autre compte ne
  // lui ouvre rien — il ne fait que fermer ses propres écritures jusqu'à la sortie de la vue.
  if (isAuthed && view && viewAsVerdict({ method: request.method, path }) === "refuse") {
    return withCookies(NextResponse.json({ error: READ_ONLY_MESSAGE, code: "read_only" }, { status: 403 }), response);
  }

  if (isAuthed && path === "/login") {
    const next = afterLoginPath(request.cookies.get(CONSENT_RETURN_COOKIE)?.value);
    const q = next.indexOf("?");
    return q < 0 ? redirectTo(request, next) : redirectTo(request, next.slice(0, q), { search: next.slice(q) });
  }

  // Paywall (lib/paywall.ts) : sans abonnement en cours, un compte connecté n'entre que sur la
  // page de paiement et les quelques adresses qui restent ouvertes. La base dit qui a accès
  // (`kairo_has_access`, migration 140) ; c'est AUSSI elle qui ferme les données (RLS) : ce
  // renvoi n'est que l'écran juste. Réponse illisible (panne, migration absente) : on laisse
  // passer, la RLS reste le verrou.
  // Pas de question pour les adresses qui restent ouvertes sans abonnement. Et un « oui » de la
  // base vaut une minute pour ce compte (`ACCESS_TTL_MS`) : chaque page préchargeait ~11 liens de
  // la sidebar, chacun avec sa question, en rafale sur une base déjà juste (mesuré le 26/10). Next
  // retire les en-têtes RSC (`next-router-prefetch`…) avant le middleware : un préchargement ne se
  // reconnaît pas ici. Un « non » n'est jamais gardé (l'abonné qui vient de payer entre aussitôt) ;
  // un accès qui se termine se voit au plus une minute plus tard à l'écran — la RLS, elle, ferme
  // les données tout de suite.
  if (isAuthed && paywallEnabled() && !paywallExempt(path)) {
    let hasAccess = true;
    // Pendant une vue, la base répond pour le compte visé : le « oui » se garde sous ce couple.
    const accessKey = userId && viewing ? `${userId}:${viewing.userId}` : userId;
    if (!accessRecentlyGranted(accessKey)) {
      try {
        const answer = await supabase.rpc("kairo_has_access");
        hasAccess = accessFrom(answer);
        // Seul un « oui » explicite est gardé : une erreur laisse passer (la RLS garde le verrou),
        // sans que ce passage vaille pour la minute qui suit.
        rememberAccess(accessKey, !answer.error && answer.data === true);
      } catch {
        /* injoignable : la base garde le verrou */
      }
    }
    const verdict = paywallVerdict({ path, method: request.method, hasAccess });
    if (verdict === "redirect") return withCookies(redirectTo(request, PAYWALL_PATH), response);
    if (verdict === "refuse") {
      return withCookies(NextResponse.json({ error: SUBSCRIPTION_REQUIRED, code: "subscription_required" }, { status: 402 }), response);
    }
  }

  // Défensif : si l'auth a échoué DÉFINITIVEMENT sur une route publique avec
  // un cookie présent, on nettoie au passage pour éviter des tentatives répétées.
  if (definitiveFailure && isPublic) purgeSupabaseCookies(request, response);

  return response;
}

/**
 * Les comptes à qui la base vient de répondre « oui » (identifiant → fin de validité), par instance
 * du middleware. Borné : au-delà de `ACCESS_CACHE_MAX` entrées, tout est oublié (on redemande).
 */
const ACCESS_TTL_MS = 60_000;
const ACCESS_CACHE_MAX = 1000;
const accessGranted = new Map<string, number>();

function accessRecentlyGranted(userId: string | null, now = Date.now()): boolean {
  if (!userId) return false;
  const until = accessGranted.get(userId);
  if (until === undefined) return false;
  if (until > now) return true;
  accessGranted.delete(userId);
  return false;
}

function rememberAccess(userId: string | null, granted: boolean, now = Date.now()): void {
  if (!userId) return;
  if (!granted) {
    accessGranted.delete(userId);
    return;
  }
  if (accessGranted.size >= ACCESS_CACHE_MAX) accessGranted.clear();
  accessGranted.set(userId, now + ACCESS_TTL_MS);
}

/** Une réponse de remplacement garde les cookies de session que `getClaims` vient de rafraîchir. */
function withCookies(target: NextResponse, source: NextResponse): NextResponse {
  for (const cookie of source.cookies.getAll()) target.cookies.set(cookie);
  return target;
}
