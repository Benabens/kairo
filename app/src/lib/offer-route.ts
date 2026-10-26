/**
 * L'adresse d'une offre (module pur) : chaque offre a sa page, `/offres/<id>`, partageable et
 * rechargeable. Partout où une offre se clique, c'est un vrai lien : un clic simple ouvre la fiche
 * par-dessus l'écran (l'adresse suit, le retour arrière la ferme) ; Cmd / Ctrl / Maj / Alt ou la
 * molette laissent le navigateur suivre le lien — l'ANNONCE d'origine dans un nouvel onglet
 * (décision de Ben du 26/10), ou la page de l'offre quand elle n'a pas d'annonce lisible.
 */

export function offerHref(id: string): string {
  return `/offres/${encodeURIComponent(id)}`;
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

/**
 * L'adresse de l'annonce d'origine, si elle peut servir de lien : http ou https seulement (jamais
 * `javascript:`, `data:` ni une adresse relative — l'adresse vient d'un site d'employeur ou d'un
 * compte). Sinon null.
 */
export function annonceHref(url: string | null | undefined): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Où mène le lien d'une offre quand le navigateur le suit (Cmd / Ctrl + clic, molette, « Ouvrir dans
 * un nouvel onglet ») : l'annonce d'origine dans un nouvel onglet, sinon la page de l'offre. Le clic
 * simple, lui, est intercepté : la fiche.
 */
export function offerLinkTarget(id: string, url: string | null | undefined): { href: string; external: boolean } {
  const annonce = annonceHref(url);
  return annonce ? { href: annonce, external: true } : { href: offerHref(id), external: false };
}
