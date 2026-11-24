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
 * Ce qui change de place quand la barre se replie (le bouton passe sous le logo, les liens
 * descendent et se resserrent) : chacun part de là où il était et glisse à sa place
 * (`data-sidebar-flip`, aiapply.css), au lieu d'y sauter à la première image (chantier fluidité,
 * 24/11/2026). Le mouvement est en CSS ; ici, seulement les deux mesures.
 */
const FLIP = ".sbar .side-toggle, .sbar .side-search, .sbar .side-link, .sbar .scan-last, .sbar .side-card";

function applyState(root: HTMLElement, next: SidebarState): void {
  if (next === "collapsed") root.dataset.sidebar = "collapsed";
  else delete root.dataset.sidebar;
}

/**
 * Replie ou déplie. `animate` : un clic glisse (≤ 200 ms) ; le raccourci clavier change d'un coup —
 * un geste répété cent fois par jour ne doit jamais attendre une animation.
 */
export function setSidebar(next: SidebarState, { animate = false }: { animate?: boolean } = {}): void {
  const root = document.documentElement;
  clearTimeout(settle);
  if (animate) {
    // Avant : la place affichée (en plein glissement si on rappuie, d'où il repart).
    const els = Array.from(document.querySelectorAll<HTMLElement>(FLIP));
    const before = els.map((el) => el.getBoundingClientRect());
    delete root.dataset.sidebarFlip;
    root.dataset.sidebarAnim = "";
    applyState(root, next);
    // Après : la place d'arrivée (mesurer applique le nouvel état, sans glissement en cours). Toutes
    // les mesures d'abord, puis les écritures : une seule mise en page.
    const after = els.map((el) => el.getBoundingClientRect());
    els.forEach((el, i) => {
      el.style.setProperty("--flip-x", `${Math.round(before[i].left - after[i].left)}px`);
      el.style.setProperty("--flip-y", `${Math.round(before[i].top - after[i].top)}px`);
    });
    root.dataset.sidebarFlip = "";
    settle = setTimeout(() => {
      delete root.dataset.sidebarAnim;
      delete root.dataset.sidebarFlip;
    }, 260);
  } else {
    delete root.dataset.sidebarAnim;
    delete root.dataset.sidebarFlip;
    applyState(root, next);
  }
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
