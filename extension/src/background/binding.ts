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
  /**
   * Mode générique : l'origine que la personne a confirmée pour ce remplissage, dans cet onglet
   * (`confirmSite`). Sans effet pour un remplissage rattaché à son annonce.
   */
  site?: string;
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

/* ------------------------------------------------------------------ */
/* Mode générique : un formulaire que Kairo ne connaît pas             */
/* (docs/COPILOT-PLATFORMS.md, « qui a le droit de recevoir un dossier ») */
/* ------------------------------------------------------------------ */

/** L'origine https d'une adresse ; null : pas une page web sûre. */
function originOf(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Les agrégateurs d'annonces : le copilote n'y lit ni n'y écrit jamais (leurs conditions
 * d'utilisation interdisent d'y automatiser quoi que ce soit — spec Q3). La personne clique leur
 * « Postuler », arrive chez l'employeur, et c'est là que le copilote peut servir.
 */
const AGGREGATORS = /(^|\.)(linkedin\.com|licdn\.com|lnkd\.in|indeed\.[a-z]{2,4}(\.[a-z]{2})?)$/i;

export function isAggregator(url: string | undefined): boolean {
  try {
    // « www.linkedin.com. » est le même site : le point final d'un nom d'hôte ne change rien.
    return AGGREGATORS.test(new URL(url ?? "").hostname.replace(/\.+$/, ""));
  } catch {
    return false;
  }
}

/**
 * Ce remplissage peut-il se faire ailleurs que sur une annonce reconnue ? Seulement si le SERVEUR
 * ne lui connaît aucune plateforme (offre d'un agrégateur, portail maison). Un remplissage
 * Greenhouse ou Lever, lui, ne sert que SON annonce — quoi que dise son rattachement.
 */
export function mayGoAnywhere(bound: Binding | null): boolean {
  return bound !== null && bound.jobRef === null;
}

/**
 * Le site que la personne doit confirmer avant que rien ne s'écrive dans cet onglet ; null : rien
 * à confirmer (remplissage rattaché à son annonce, site déjà confirmé, page qui n'est pas en https).
 */
export function pendingSite(bound: Binding | null, tabUrl: string | undefined): string | null {
  const origin = originOf(tabUrl);
  return mayGoAnywhere(bound) && origin !== null && bound!.site !== origin ? origin : null;
}

/**
 * Le oui de la personne : ce site, pour ce remplissage, dans cet onglet. Rend le rattachement à
 * garder — sans document admis : celui qui se présentera devra être de ce site. null : refusé.
 */
export function confirmSite(bound: Binding | null, tabUrl: string | undefined, shown?: string): Binding | null {
  const origin = originOf(tabUrl);
  if (!mayGoAnywhere(bound) || origin === null || isAggregator(tabUrl)) return null;
  // Le oui porte le site que la carte MONTRAIT : si l'onglet a changé de site entre l'affichage
  // et le clic, ce n'est pas à celui-là qu'elle a dit oui.
  if (shown !== undefined && shown !== origin) return null;
  return { runId: bound!.runId, jobRef: null, site: origin };
}

/**
 * Le rattachement de l'onglet, mis à jour d'après ce que le SERVEUR dit maintenant de l'annonce
 * du remplissage. Un remplissage sans plateforme peut en gagner une en route (la personne a
 * confirmé une page Greenhouse : son dossier est désormais celui de cette annonce) : dès lors il
 * ne se confirme plus nulle part ailleurs, et son ancien oui ne vaut plus.
 */
export function refreshed(bound: Binding, serverJobRef: string | null): Binding {
  if (serverJobRef === bound.jobRef) return bound;
  if (serverJobRef === null) return { ...bound, jobRef: null };
  return { runId: bound.runId, jobRef: serverJobRef, ...(bound.documentId ? { documentId: bound.documentId } : {}) };
}

/** Ce document est-il admis par le oui de la personne ? Document principal, https, même origine. */
export function admits(bound: Binding | null, sender: Sender): boolean {
  if (!mayGoAnywhere(bound) || !bound!.site) return false;
  if (sender.frameId !== 0 || !sender.documentId || isAggregator(sender.url)) return false;
  return originOf(sender.url) === bound!.site;
}
