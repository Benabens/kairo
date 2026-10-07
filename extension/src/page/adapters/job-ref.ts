/**
 * Identité d'une annonce (`<board>/<id>`) lue dans l'adresse d'une page. Module pur.
 *
 * C'est par elle que la page se rattache à un remplissage : or l'adresse est choisie par qui
 * publie le lien. Seule compte donc la partie qui CHOISIT le formulaire servi (revue de
 * sécurité du 08/10 — `…?for=a&token=1#&gh_jid=9` rattachait le formulaire de « a » au
 * remplissage de l'annonce 9) :
 *  - hôte Greenhouse : `for` + `token` de l'adresse embed, sinon le chemin `/<board>/jobs/<id>` ;
 *  - formulaire hébergé par l'employeur : le chemin de sa recette ; son paramètre (`gh_jid`)
 *    ne peut que le confirmer ;
 *  - jamais le fragment, que le serveur ne voit pas ; jamais `gh_jid` sur un hôte Greenhouse.
 */
import { GREENHOUSE_HOST, HOSTED, type HostedRecipe } from "./greenhouse-recipe";

const BOARD = /^[a-z0-9_-]+$/i;
const ID = /^\d+$/;
const EMBED_PATH = /^\/embed\/job_app\/?$/;
const POSTING_PATH = /^\/([a-z0-9_-]+)\/jobs\/(\d+)(?:\/|$)/i;

/** La recette de l'employeur qui héberge cette page, s'il y en a une. */
export function hostedRecipeFor(url: URL): HostedRecipe | null {
  return HOSTED.find((h) => h.host.test(url.hostname)) ?? null;
}

export function jobRefOf(url: URL): string | null {
  const hosted = hostedRecipeFor(url);
  if (hosted) {
    const id = hosted.jobId.path.exec(url.pathname)?.[1];
    const echoed = url.searchParams.get(hosted.jobId.param);
    return id && (echoed === null || echoed === id) ? `${hosted.board}/${id}` : null;
  }
  if (!GREENHOUSE_HOST.test(url.hostname)) return null;
  if (EMBED_PATH.test(url.pathname)) {
    const board = url.searchParams.get("for") ?? "", id = url.searchParams.get("token") ?? "";
    return BOARD.test(board) && ID.test(id) ? `${board}/${id}` : null;
  }
  const path = POSTING_PATH.exec(url.pathname);
  return path ? `${path[1]}/${path[2]}` : null;
}
