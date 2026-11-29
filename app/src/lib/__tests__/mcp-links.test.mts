/** `/mcp` et `/aide/claude` ne sont plus des pages de l'app : elles redirigent (308, next.config) vers la page MCP de la
 * landing. Un `<Link>` vers elles est préchargé, sa requête RSC suit la redirection vers kairocareer.app et la CSP
 * (`connect-src 'self'`) la bloque : erreur console sur l'écran, sentinelle rouge du 27/11 au 30/11/2026 (Entraînement).
 * Les liens visent `MCP_PAGE_URL` / `MCP_PAGE_URL_FR` (`lib/mcp/page.ts`) dans une vraie balise `<a>`. `npm test`. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const SRC = fileURLToPath(new URL("..", new URL("..", import.meta.url)));

/** Fichiers qui nomment ces chemins sans y mener : liste des pages publiques, robots.txt, commande `/mcp` de Claude Code. */
const ALLOWED = new Set(["lib/auth-guard.ts", "app/robots.ts", "lib/mcp/guide.ts"]);

/** Une chaîne qui vaut `/mcp` ou `/aide/claude` (ancre ou paramètres compris) ; `/mcp.md` reste une vraie adresse de l'app. */
const REDIRECTED = /(["'`])\/(?:mcp|aide\/claude)(?:[#?][^"'`]*)?\1/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

function withoutComments(text: string): string {
  return text.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

describe("liens vers la page MCP", () => {
  it("aucun écran ne relie /mcp ou /aide/claude (redirections hors de l'app)", () => {
    const offenders = sources(SRC)
      .map((path) => relative(SRC, path))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => REDIRECTED.test(withoutComments(readFileSync(join(SRC, rel), "utf8"))));
    assert.deepEqual(offenders, [], "utilise MCP_PAGE_URL_FR (lib/mcp/page.ts) dans un <a>");
  });

  it("la page MCP n'est jamais un <Link> (préchargé)", () => {
    const offenders = sources(SRC)
      .map((path) => relative(SRC, path))
      .filter((rel) => /<Link\b[^>]*href=\{MCP_PAGE_URL/.test(readFileSync(join(SRC, rel), "utf8")));
    assert.deepEqual(offenders, []);
  });
});
