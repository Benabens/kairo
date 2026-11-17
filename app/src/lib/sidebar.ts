/**
 * Barre latérale repliée ou dépliée (17/11/2026). Le choix vit sur l'appareil (localStorage
 * `kairo.sidebar`) et se pose en `data-sidebar="collapsed"` sur <html> AVANT le premier rendu, par
 * le script inline du layout racine (`SIDEBAR_BOOT`, même mécanique que le thème) : aucun saut de
 * mise en page, aucun écart d'hydratation (React ne gère pas cet attribut). Ce module n'a pas de
 * React : la partie réactive est dans `sidebar-client.ts`.
 *
 * Le repli ne vaut qu'au-dessus de 920 px : en dessous, la barre est déjà un rail d'icônes.
 */
export type SidebarState = "collapsed" | "expanded";
export const SIDEBAR_KEY = "kairo.sidebar";
/** Largeur à partir de laquelle la barre peut se déplier (même seuil que `aiapply.css`). */
export const SIDEBAR_WIDE = "(min-width: 921px)";

export function isSidebarState(v: unknown): v is SidebarState {
  return v === "collapsed" || v === "expanded";
}

/** Script inline : lit le choix gardé et pose l'attribut. Pas de dépendance, jamais d'erreur. */
export const SIDEBAR_BOOT = `(function(){try{if(localStorage.getItem(${JSON.stringify(SIDEBAR_KEY)})==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}})()`;

/** ⌘\ sur un Mac, Ctrl+\ ailleurs. La touche se lit par son nom ou sa place (claviers AZERTY). */
export function isSidebarShortcut(e: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey">, mac: boolean): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && (e.key === "\\" || e.code === "Backslash");
}
