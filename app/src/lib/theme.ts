/**
 * Thème clair / sombre (refonte « Kravio », 17/10/2026). Sombre par défaut (choix de Ben) ;
 * le clair est fidèle à la référence. Le choix vit dans localStorage (`kairo-theme`) et se
 * pose en `data-theme` sur <html> AVANT le premier rendu par le script inline du layout
 * (`THEME_BOOT`, aucun flash). Ce module n'a pas de React : le layout serveur le lit ;
 * la partie réactive (`useTheme`, `setTheme`) est dans `theme-client.ts`.
 */
export type Theme = "light" | "dark";
export const THEME_KEY = "kairo-theme";
export const DEFAULT_THEME: Theme = "dark";

/** Couleur de la barre du navigateur (meta theme-color) : le fond de page de chaque thème. */
export const THEME_COLOR: Record<Theme, string> = { dark: "#0a0b0e", light: "#f9f9fa" };

/**
 * Script inline du layout : lit le choix gardé, pose l'attribut et la couleur de barre. Pas de
 * dépendance, pas de flash. `?theme=light|dark` dans l'adresse impose un thème à CETTE page
 * seulement, sans rien garder (aperçus côte à côte, captures).
 */
export const THEME_BOOT = `(function(){try{var q=new URLSearchParams(location.search).get("theme");var t=q==="light"||q==="dark"?q:localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",${JSON.stringify(THEME_COLOR)}[t])}}catch(e){}})()`;

export function isTheme(v: unknown): v is Theme {
  return v === "light" || v === "dark";
}
