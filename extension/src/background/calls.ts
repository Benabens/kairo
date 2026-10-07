/**
 * Quels appels de l'API de Kairo le service worker relaie-t-il ? Module pur.
 *
 * Le service worker porte le jeton : il ne colle jamais dans une adresse un chemin qu'il n'a
 * pas lu. Le moteur d'adresses lit « \ » comme « / » et « %2e%2e » comme « .. » : un segment
 * peut sortir de la route où on croit le poser (`/fields/..\..\..\batches`).
 */
import type { Method } from "../shared/messages";

/** Un chemin fait de segments ordinaires : ni segment vide, ni « . » / « .. » (même encodés), ni « \ », ni fragment. */
function plain(path: string): boolean {
  if (!path.startsWith("/") || /[\\#]/.test(path)) return false;
  const [route, ...query] = path.split("?");
  if (query.length > 1) return false;
  return route.slice(1).split("/").every((segment) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return false;
    }
    return decoded !== "" && decoded !== "." && decoded !== ".." && !/[\\/]/.test(decoded);
  });
}

/** Les cinq appels du script de page, relatifs à SON remplissage (`/runs/<id>` + chemin). */
const PAGE_CALLS: readonly (readonly [Method, RegExp])[] = [
  ["GET", /^$/],
  ["PATCH", /^$/],
  ["POST", /^\/survey$/],
  ["POST", /^\/submitted$/],
  ["PUT", /^\/fields\/[^/?]+$/],
];

export function pageCall(method: Method, path: string): boolean {
  return (path === "" || plain(path)) && PAGE_CALLS.some(([m, rx]) => m === method && rx.test(path));
}

/** Le panneau (page de l'extension) vise l'API du copilote, sans en sortir. */
export function panelPath(path: string): boolean {
  return plain(path);
}
