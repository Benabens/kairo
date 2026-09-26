/**
 * Réessai borné d'une lecture serveur quand PostgREST rejette un jeton
 * pourtant valide (décalage d'horloge Auth ↔ PostgREST, « JWT issued at
 * future », PGRST303).
 *
 * Pourquoi : le 25/09/2026, 2 s après un rafraîchissement RÉUSSI de la
 * session, une requête sur douze a reçu ce 401 ; l'ancien code prenait tout
 * 401 pour une session morte, purgeait les cookies et renvoyait Ben sur
 * /login. Le 26/09 à 19:32 (juste après une connexion Google), le décalage
 * a dépassé les ~3 s du premier correctif : l'erreur remontait alors à la
 * page d'erreur. Le rejet reste transitoire : le jeton porte un `iat` en
 * avance sur l'horloge de PostgREST et passe dès que celle-ci l'a rattrapé.
 *
 * Deux budgets : « JWT issued at future » (décalage d'horloge avéré) est
 * réessayé ~15 s (1+2+3+4+5) ; toute autre erreur d'auth garde ~3 s. Module
 * pur (pas de `server-only`) pour être testable.
 */
import { isAuthLikeError, isClockSkewError } from "./auth-guard";

export const SKEW_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 3000, 4000, 5000];
export const AUTH_RETRY_DELAYS_MS: readonly number[] = [1000, 2000];

export type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  /** Réessais pour un décalage d'horloge (« JWT issued at future »). */
  skewDelays?: readonly number[];
  /** Réessais pour les autres erreurs d'auth (JWT / 401 PostgREST). */
  delays?: readonly number[];
  sleep?: Sleep;
  /** Journal des tentatives (tests / diagnostic). */
  onRetry?: (attempt: number, err: unknown) => void;
}

/**
 * Exécute `run` ; sur une erreur « d'auth » (JWT / 401 PostgREST), attend puis
 * réessaie selon le budget de cette erreur. Toute autre erreur remonte telle
 * quelle, immédiatement. La dernière erreur d'auth remonte si le budget est
 * épuisé — c'est alors à l'appelant de décider (vérifier le jeton localement
 * avant de conclure à une session morte ; ne jamais afficher une erreur pour
 * un simple décalage d'horloge).
 */
export async function withClockSkewRetry<T>(
  run: () => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const sleep = opts.sleep ?? realSleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (!isAuthLikeError(err)) throw err;
      const delays = isClockSkewError(err)
        ? (opts.skewDelays ?? SKEW_RETRY_DELAYS_MS)
        : (opts.delays ?? AUTH_RETRY_DELAYS_MS);
      if (attempt >= delays.length) throw err;
      opts.onRetry?.(attempt + 1, err);
      await sleep(delays[attempt]);
    }
  }
}
