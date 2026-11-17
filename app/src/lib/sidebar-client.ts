"use client";

/** Côté client de la barre latérale repliable (lib/sidebar.ts) : lire, changer, suivre. */
import { useSyncExternalStore } from "react";
import { SIDEBAR_KEY, type SidebarState } from "./sidebar";

const EVENT = "kairo:sidebar";

/** État lu sur <html> (le script de démarrage l'a posé) ; dépliée côté serveur. */
export function getSidebar(): SidebarState {
  if (typeof document === "undefined") return "expanded";
  return document.documentElement.dataset.sidebar === "collapsed" ? "collapsed" : "expanded";
}

let settle: ReturnType<typeof setTimeout> | undefined;

/**
 * Replie ou déplie. `animate` : un clic glisse (≤ 200 ms) ; le raccourci clavier change d'un coup —
 * un geste répété cent fois par jour ne doit jamais attendre une animation.
 */
export function setSidebar(next: SidebarState, { animate = false }: { animate?: boolean } = {}): void {
  const root = document.documentElement;
  clearTimeout(settle);
  if (animate) {
    root.dataset.sidebarAnim = "";
    settle = setTimeout(() => delete root.dataset.sidebarAnim, 260);
  } else {
    delete root.dataset.sidebarAnim;
  }
  if (next === "collapsed") root.dataset.sidebar = "collapsed";
  else delete root.dataset.sidebar;
  try {
    localStorage.setItem(SIDEBAR_KEY, next);
  } catch {
    /* navigation privée : le choix ne survit pas au rechargement, la barre change quand même */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** L'état courant, réactif (rendu serveur : dépliée). */
export function useSidebar(): SidebarState {
  return useSyncExternalStore(subscribe, getSidebar, () => "expanded");
}
