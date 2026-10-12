/**
 * Quel document a le droit de servir quel remplissage ? Module pur.
 *
 * Revue de sécurité du 08/10 : une page se rattachait à un remplissage par un numéro que
 * l'auteur de son adresse choisit, et tout cadre de l'onglet héritait du remplissage — CV
 * compris. Trois règles, toutes ici :
 *  - l'identité d'un document se lit dans l'adresse que CHROME rapporte (`sender.url`), jamais
 *    dans ce que le script de page déclare, et seulement dans ce qui choisit le formulaire servi
 *    (`jobRefOf`) ;
 *  - seul le document principal d'un onglet sert un remplissage (un formulaire embarqué dans
 *    la page d'un tiers : jamais — S1 n'ouvre que l'adresse du formulaire lui-même) ;
 *  - le remplissage est celui dont le SERVEUR dit que c'est cette annonce : même board, même
 *    numéro (`RunSummary.jobRef`).
 */
import { postingOf } from "@kairo/lib/ats";
import type { RunSummary } from "@kairo/lib/copilot";
import { CONFIRMATION_PATH, GREENHOUSE_HOST } from "../page/adapters/greenhouse-recipe";
import { hostedRecipeFor, jobRefOf } from "../page/adapters/job-ref";

/** Ce que l'onglet d'un remplissage retient (`chrome.storage.session`). */
export interface Binding {
  runId: string;
  /** L'annonce du remplissage, dite par le serveur. */
  jobRef: string | null;
  /** Le document admis à parler pour ce remplissage ; absent tant qu'aucun ne s'est présenté. */
  documentId?: string;
}

/** Ce que Chrome dit de l'émetteur d'un message (`chrome.runtime.MessageSender`). */
export interface Sender {
  url?: string;
  frameId?: number;
  documentId?: string;
}

export interface PageIdentity {
  /** `<board>/<numéro>`, ou null : l'adresse ne nomme aucune annonce. */
  jobRef: string | null;
  /** L'adresse est celle d'une page de confirmation. */
  confirmation: boolean;
}

const sameJob = (a: string | null, b: string | null): boolean => a !== null && b !== null && a.toLowerCase() === b.toLowerCase();

/** Ce que ce document est, d'après son adresse réelle. null : il ne peut servir aucun remplissage. */
export function pageOf(sender: Sender): PageIdentity | null {
  if (sender.frameId !== 0 || !sender.documentId) return null;
  let url: URL;
  try {
    url = new URL(sender.url ?? "");
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (GREENHOUSE_HOST.test(url.hostname) || hostedRecipeFor(url)) return { jobRef: jobRefOf(url), confirmation: CONFIRMATION_PATH.test(url.pathname) };
  // Les autres plateformes (Lever…) : l'annonce et la page d'après l'envoi se lisent dans
  // l'adresse, hôte exact et chemin entier (`lib/ats.ts`). Tout autre site : aucun remplissage.
  const posting = postingOf(url);
  return posting ? { jobRef: posting.ref, confirmation: posting.stage === "confirmation" } : null;
}

/**
 * Le remplissage vivant de cette annonce. Plusieurs candidats (ne devrait pas arriver : un seul
 * remplissage vivant par candidature) : aucun.
 */
export function runForJob(runs: RunSummary[], jobRef: string): RunSummary | null {
  const hits = runs.filter((r) => sameJob(r.jobRef, jobRef));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * L'onglet déjà rattaché à un remplissage le garde-t-il pour ce document ? Oui s'il est de la
 * même annonce. Une page de confirmation dont l'adresse ne nomme plus l'annonce ne vaut que
 * dans cet onglet, et après le clic de la personne (`clicked` : observé par l'agent).
 */
export function keeps(bound: Binding, page: PageIdentity, clicked: boolean): boolean {
  if (page.jobRef !== null) return sameJob(page.jobRef, bound.jobRef);
  return page.confirmation && clicked;
}
