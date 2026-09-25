/**
 * Réessai borné d'une lecture serveur quand PostgREST rejette un jeton
 * pourtant valide (décalage d'horloge Auth ↔ PostgREST, « JWT issued at
 * future », PGRST303).
 *
 * Pourquoi : le 25/09/2026, 2 s après un rafraîchissement RÉUSSI de la
 * session, une requête sur douze a reçu ce 401 ; l'ancien code prenait tout
 * 401 pour une session morte, purgeait les cookies et renvoyait Ben sur
 * /login. La session n'avait rien : le rejet est transitoire (le jeton a un
 * `iat` en avance sur l'horloge de PostgREST) et disparaît en 1 à 3 s.
 *
 * Budget par défaut ≈ 3 s (1 s puis 2 s) : les cas rapportés chez Supabase
 * dépassent parfois 2 s. Module pur (pas de `server-only`) pour être testable.
 */
import { isAuthLikeError } from "./auth-guard";

export const SKEW_RETRY_DELAYS_MS: readonly number[] = [1000, 2000];

export type Sleep = (ms: number) => Promise<void>;

const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  delays?: readonly number[];
  sleep?: Sleep;
  /** Journal des tentatives (tests / diagnostic). */
  onRetry?: (attempt: number, err: unknown) => void;
}

/**
 * Exécute `run` ; sur une erreur « d'auth » (JWT / 401 PostgREST), attend puis
 * réessaie, au plus `delays.length` fois. Toute autre erreur remonte telle
 * quelle, immédiatement. La dernière erreur d'auth remonte si le budget est
 * épuisé — c'est alors à l'appelant de décider (vérifier le jeton localement
 * avant de conclure à une session morte).
 */
export async function withClockSkewRetry<T>(
  run: () => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const delays = opts.delays ?? SKEW_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? realSleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (!isAuthLikeError(err) || attempt >= delays.length) throw err;
      opts.onRetry?.(attempt + 1, err);
      await sleep(delays[attempt]);
    }
  }
}
