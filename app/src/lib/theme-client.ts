"use client";

/** Côté client du thème (lib/theme.ts) : lire, changer, suivre. */
import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, isTheme, THEME_KEY, type Theme } from "./theme";

const EVENT = "kairo:theme";

/** Thème courant lu sur <html> (le script de démarrage l'a posé) ; sombre côté serveur. */
export function getTheme(): Theme {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const t = document.documentElement.dataset.theme;
  return isTheme(t) ? t : DEFAULT_THEME;
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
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
