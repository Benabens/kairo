"use client";

/** Côté client du thème (lib/theme.ts) : lire, changer, suivre. */
import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, isTheme, THEME_COLOR, THEME_KEY, type Theme } from "./theme";

const EVENT = "kairo:theme";

/** Thème courant lu sur <html> (le script de démarrage l'a posé) ; sombre côté serveur. */
export function getTheme(): Theme {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const t = document.documentElement.dataset.theme;
  return isTheme(t) ? t : DEFAULT_THEME;
}

/**
 * Change de thème d'un coup : sans cela, chaque élément qui a une transition de couleur (survols,
 * bordures, interrupteurs) changerait à sa vitesse et l'écran passerait par des états mélangés.
 * On coupe les transitions le temps d'un rendu, puis on les rend — sauf celles de l'interrupteur
 * qui vient d'être actionné : sa pastille glisse comme d'habitude.
 */
export function setTheme(theme: Theme): void {
  const freeze = document.createElement("style");
  freeze.dataset.kairoTheme = "freeze";
  freeze.textContent = "*:not(.sw-track):not(.sw-thumb),*::before,*::after{transition:none!important}";
  document.head.appendChild(freeze);
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  void window.getComputedStyle(document.body).backgroundColor; // applique le thème maintenant
  // Deux images plus tard, ou 120 ms au plus (un onglet caché ne rend pas d'image).
  const thaw = () => freeze.remove();
  requestAnimationFrame(() => requestAnimationFrame(thaw));
  setTimeout(thaw, 120);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* navigation privée : le choix ne survit pas au rechargement, l'écran change quand même */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Le thème courant, réactif (rendu serveur : sombre — même valeur que l'attribut par défaut). */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => DEFAULT_THEME);
}
