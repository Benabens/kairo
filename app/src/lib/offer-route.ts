/**
 * L'adresse d'une offre (module pur) : chaque offre a sa page, `/offres/<id>`, partageable et
 * rechargeable. Partout où une offre se clique, c'est un vrai lien vers cette adresse : un clic
 * simple ouvre la fiche par-dessus l'écran (l'adresse suit, le retour arrière la ferme), un clic
 * avec Cmd / Ctrl / Maj / Alt ou la molette laisse le navigateur ouvrir la page complète.
 */

export const OFFER_BASE = "/offres";

export function offerHref(id: string): string {
  return `${OFFER_BASE}/${encodeURIComponent(id)}`;
}

/** L'offre d'une adresse `/offres/<id>`, sinon null. */
export function offerIdFromPath(pathname: string): string | null {
  const m = /^\/offres\/([^/]+)\/?$/.exec(pathname);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Un UUID (offres en base) ou une offre de démonstration (`op-041`, mode fixtures). */
export function isOfferId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || /^op-\d{1,4}$/.test(id);
}

export interface ClickLike {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Vrai quand le navigateur doit garder la main (nouvel onglet, nouvelle fenêtre, téléchargement). */
export function opensElsewhere(e: ClickLike): boolean {
  return e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
}
