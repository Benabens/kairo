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

/** Script inline du layout : lit la clé, pose l'attribut. Pas de dépendance, pas de flash. */
export const THEME_BOOT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t}}catch(e){}})()`;

export function isTheme(v: unknown): v is Theme {
  return v === "light" || v === "dark";
}
