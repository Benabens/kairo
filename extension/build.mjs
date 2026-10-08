/**
 * Build de l'extension (esbuild) : `dist/` à charger en « non empaquetée » dans Chrome.
 *
 *   node build.mjs                  # Kairo en ligne : https://kairo-career.vercel.app (voir APP_ONLINE)
 *   KAIRO_API_BASE=http://localhost:3005 node build.mjs   # l'app lancée en local
 *   node build.mjs --bench          # `dist-bench/` : banc de tests (API factice, KAIRO_API_BASE requis)
 *
 * Banc seulement : les formulaires hébergés par un employeur (`BENCH_HOSTED`) sont DÉCLARÉS au
 * manifeste, pour que leur témoin reçoive le script de page sans clic — un clic sur l'icône ne
 * se rejoue pas dans Playwright. L'extension livrée, elle, n'y entre qu'au clic (`activeTab`).
 *
 * L'adresse de Kairo est le SEUL hôte auquel l'extension parle : elle est inscrite au build
 * dans le code, dans `host_permissions` et dans `externally_connectable`.
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const bench = process.argv.includes("--bench");
// Où l'APP répond aujourd'hui (constaté le 08/10 : kairocareer.app sert la landing, /login y
// rend 404 ; app.kairocareer.app ne résout pas encore). À changer ici le jour de la bascule
// du domaine — ou, sans toucher au code, par KAIRO_API_BASE au build.
const APP_ONLINE = "https://kairo-career.vercel.app";
const apiBase = (process.env.KAIRO_API_BASE ?? APP_ONLINE).replace(/\/$/, "");
if (bench && !process.env.KAIRO_API_BASE) throw new Error("--bench : KAIRO_API_BASE (adresse de l'API factice) requis.");
const origin = new URL(apiBase).origin;
const out = path.join(root, bench ? "dist-bench" : "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
/** Sites d'employeurs servis d'office dans le build du banc (voir l'en-tête). */
const BENCH_HOSTED = ["https://www.janestreet.com/*"];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const common = {
  bundle: true,
  target: "chrome116",
  logLevel: "warning",
  minify: !bench && !/localhost|127\.0\.0\.1/.test(apiBase),
  alias: { "@kairo/lib": path.resolve(root, "../app/src/lib") },
  define: {
    __KAIRO_API_BASE__: JSON.stringify(apiBase),
    __KAIRO_VERSION__: JSON.stringify(pkg.version),
    __KAIRO_EMAIL_CODE__: JSON.stringify(process.env.KAIRO_EMAIL_CODE === "1"),
    "process.env.NODE_ENV": '"production"',
  },
};

await Promise.all([
  // Script de page : un seul fichier, sans modules (monde isolé de chaque cadre).
  build({ ...common, entryPoints: [path.join(root, "src/page/content.ts")], outfile: path.join(out, "content.js"), format: "iife" }),
  build({ ...common, entryPoints: [path.join(root, "src/background/sw.ts")], outfile: path.join(out, "sw.js"), format: "esm" }),
  build({ ...common, entryPoints: [path.join(root, "src/panel/main.tsx")], outfile: path.join(out, "panel.js"), format: "iife", jsx: "automatic", loader: { ".css": "css" } }),
]);

fs.copyFileSync(path.join(root, "src/panel/panel.html"), path.join(out, "panel.html"));
fs.copyFileSync(path.join(root, "../app/public/logo/icon-192.png"), path.join(out, "icon.png"));

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
manifest.version = pkg.version;
manifest.host_permissions = [...manifest.host_permissions, ...(bench ? BENCH_HOSTED : []), `${origin}/*`];
if (bench) manifest.content_scripts[0].matches = [...manifest.content_scripts[0].matches, ...BENCH_HOSTED];
manifest.externally_connectable = { matches: [`${origin}/*`] };
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log(`extension ${pkg.version} → ${path.relative(root, out)}/ (Kairo : ${apiBase})`);
