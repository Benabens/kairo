/**
 * Fichiers publics du serveur (`mcp/public/`, dessinés par `scripts/icons.mts`) : le logo à toutes
 * les tailles annoncées dans `serverInfo.icons`, `/favicon.ico`, `/apple-touch-icon.png`, et une page
 * d'accueil `/` qui les déclare (`<link rel="icon">`) : un service de favicons (celui de Google, lu par
 * les clients pour un connecteur personnalisé) ne trouve rien sur un domaine dont l'accueil répond 404.
 * Lus une fois au démarrage. Publics comme le document RFC 9728 : ni compte, ni contrôle d'Origin (un
 * annuaire ou un client web les affiche depuis son propre domaine). Cache d'une heure : un nouveau logo
 * se propage dans la journée sans changer d'adresse.
 */
import { readFileSync } from "node:fs";

export interface Icon {
  body: Buffer;
  type: string;
}

/** Chemin servi → [fichier de `mcp/public/`, type]. */
export const PUBLIC_FILES: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/favicon.ico": ["favicon.ico", "image/x-icon"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/icon-48.png": ["icon-48.png", "image/png"],
  "/icon-96.png": ["icon-96.png", "image/png"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
  "/apple-touch-icon.png": ["apple-touch-icon.png", "image/png"],
};

/** `mcp/public/` depuis `src/transport/http/` (tsx) comme depuis `dist/transport/http/` (image). */
const PUBLIC_DIR = new URL("../../../public/", import.meta.url);

/** Fichiers présents ; un fichier absent est simplement non servi (404), jamais un refus de démarrer. */
export function loadIcons(dir: URL = PUBLIC_DIR): Map<string, Icon> {
  const out = new Map<string, Icon>();
  for (const [path, [file, type]] of Object.entries(PUBLIC_FILES)) {
    try {
      out.set(path, { body: readFileSync(new URL(file, dir)), type });
    } catch {
      // absent : non servi
    }
  }
  return out;
}

export const ICON_HEADERS = {
  "cache-control": "public, max-age=3600",
  "access-control-allow-origin": "*",
  // SVG et page d'accueil servis tels quels : aucun script ne doit pouvoir s'y exécuter.
  "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
} as const;
