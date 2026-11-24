/**
 * Le cache des écrans (chantier fluidité, tour 2, 24/11/2026). Next garde 30 s chaque écran déjà
 * vu ou préchargé (`staleTimes`, next.config.ts) : y revenir est immédiat, sans serveur. Toute
 * écriture du compte vide ce cache sur-le-champ, à son départ et à son arrivée, pour qu'aucun écran
 * ne montre une donnée d'avant l'écriture.
 *
 * Pourquoi ici et pas dans les actions : Next 15.5 ne vide le cache du navigateur qu'à une action
 * qui appelle `revalidatePath` / `revalidateTag`, et sa réponse relit alors toute la page en cours
 * (une lecture complète de plus à chaque écriture, trop chère sur la base actuelle). Les écritures
 * passent par trois chemins (≈ 200 actions serveur, les routes `/api/*`, les écritures Supabase du
 * navigateur) : on les reconnaît toutes à leur requête, une seule fois (`watchAccountWrites`, branché par le
 * shell). Une écriture ajoutée demain est couverte sans rien faire.
 *
 * Vider le cache passe par l'état interne du routeur de Next (`prefetchCache`) : il n'existe pas
 * d'appel public qui le vide sans relire la page affichée. Si une version de Next le retire,
 * `purgeScreenCache` se rabat sur `router.refresh()` (public, plus cher), et
 * `__tests__/screen-cache.test.mts` le signale.
 */
import { getCurrentAppRouterState, publicAppRouterInstance } from "next/dist/client/components/app-router-instance";
import { isAccountWrite } from "@/lib/account-write";

/** Vrai entre une écriture et la relecture qui suit un retour arrière (voir `refreshAfterRestore`). */
let wroteSinceRestore = false;

/** Vide le cache des écrans : la prochaine navigation relit le serveur. */
export function purgeScreenCache(): void {
  const state = getCurrentAppRouterState();
  if (!state) return; // routeur pas encore monté : rien en cache
  wroteSinceRestore = true;
  if (state.prefetchCache instanceof Map) state.prefetchCache.clear();
  else publicAppRouterInstance.refresh();
}

/**
 * Le retour arrière (et avant) réaffiche la page gardée par Next dans l'historique, quel que soit
 * le cache : après une écriture, on la relit une fois, juste après que Next l'a remise.
 */
function refreshAfterRestore(): void {
  if (!wroteSinceRestore) return;
  wroteSinceRestore = false;
  setTimeout(() => publicAppRouterInstance.refresh(), 0);
}

/**
 * Reconnaître chaque écriture du compte à sa requête et vider le cache, à son départ (une navigation
 * pendant l'écriture ne reprend pas un écran d'avant) et à son arrivée, réussie ou non (un écran
 * préchargé pendant l'écriture ne survit pas). L'appel passe tel quel : on ne lit que sa méthode,
 * son adresse et ses en-têtes, jamais son corps. Rend de quoi tout débrancher.
 */
export function watchAccountWrites(supabaseUrl: string | undefined): () => void {
  const nativeFetch = window.fetch;
  window.fetch = function fetchWatchingWrites(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (!isAccountWrite(input, init, window.location.origin, supabaseUrl)) return nativeFetch.call(window, input, init);
    writeStarted();
    return nativeFetch.call(window, input, init).finally(writeEnded);
  };
  window.addEventListener("popstate", refreshAfterRestore);
  return () => {
    window.fetch = nativeFetch;
    window.removeEventListener("popstate", refreshAfterRestore);
  };
}

/*
 * Une navigation qui croise une écriture (l'une part pendant que l'autre est en vol) a pu lire
 * l'écran d'arrivée avant l'écriture : il est relu une fois, quand toutes les écritures sont
 * finies. (Next ne relit de lui-même que le cas d'une action serveur coupée par la navigation.)
 */
let writesInFlight = 0;
let navigating = false;
let crossed = false;

/** Appelé par la navigation en cours (components/shell/nav-pending.tsx) : partie, ou arrivée. */
export function noteNavigation(pending: boolean): void {
  navigating = pending;
  if (pending && writesInFlight > 0) crossed = true;
}

function writeStarted(): void {
  writesInFlight += 1;
  if (navigating) crossed = true;
  purgeScreenCache();
}

function writeEnded(): void {
  writesInFlight = Math.max(0, writesInFlight - 1);
  purgeScreenCache();
  if (writesInFlight === 0 && crossed && getCurrentAppRouterState()) {
    crossed = false;
    publicAppRouterInstance.refresh();
  }
}
