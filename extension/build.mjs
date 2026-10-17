/**
 * Build de l'extension (esbuild).
 *
 *   node build.mjs            # `dist/` : Kairo en ligne (APP_ONLINE), à charger « non empaquetée »
 *                             #           — identifiant fixe (clé du manifeste), connu de l'app
 *   node build.mjs --store    # `dist-store/` : le paquet du Chrome Web Store (sans `key` : le
 *                             #           Web Store attribue son identifiant) — voir package.mjs
 *   KAIRO_API_BASE=http://localhost:3005 node build.mjs   # mode dev : l'app lancée en local
 *   node build.mjs --bench    # `dist-bench/` : banc de tests (API factice, KAIRO_API_BASE requis)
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
const store = process.argv.includes("--store");
// Où l'APP répond (docs/DOMAIN.md : app.kairocareer.app depuis le 09/10 ; kairocareer.app est la
// landing). Le mode dev vise une autre adresse sans toucher au code : KAIRO_API_BASE au build.
const APP_ONLINE = "https://app.kairocareer.app";
const apiBase = (process.env.KAIRO_API_BASE ?? APP_ONLINE).replace(/\/$/, "");
if (bench && !process.env.KAIRO_API_BASE) throw new Error("--bench : KAIRO_API_BASE (adresse de l'API factice) requis.");
if (store && apiBase !== APP_ONLINE) throw new Error(`--store : le paquet du Web Store ne parle qu'à ${APP_ONLINE} (KAIRO_API_BASE est posé).`);
const dev = !bench && apiBase !== APP_ONLINE;
const origin = new URL(apiBase).origin;
const out = path.join(root, bench ? "dist-bench" : store ? "dist-store" : "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
/** Sites d'employeurs servis d'office dans le build du banc (voir l'en-tête). */
// Les deux derniers : des sites fictifs « inconnus de Kairo », pour éprouver le mode générique.
// Banc seulement. Workday : simule l'accès que donne, en vrai, le clic sur l'icône (activeTab) —
// le paquet distribué ne déclare aucun hôte Workday.
const BENCH_HOSTED = ["https://www.janestreet.com/*", "https://careers.example.org/*", "https://other.example.net/*", "https://acme.wd5.myworkdayjobs.com/*"];
const ICON_SIZES = [16, 32, 48, 128];
/** Textes du manifeste (≤ 132 caractères pour la description : limite du Web Store). */
const LOCALES = {
  fr: {
    extName: "Kairo — copilote de candidature",
    extShortName: "Kairo",
    extDescription: "Remplit les formulaires de candidature des offres que tu suis dans Kairo. Tu relis, tu envoies.",
    actionTitle: "Kairo — ouvrir le copilote",
  },
  en: {
    extName: "Kairo — job application copilot",
    extShortName: "Kairo",
    extDescription: "Fills in job application forms for the offers you track in Kairo. You review, you submit.",
    actionTitle: "Kairo — open the copilot",
  },
};
for (const messages of Object.values(LOCALES)) {
  if (messages.extDescription.length > 132) throw new Error("Description du manifeste : 132 caractères au plus.");
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const common = {
  bundle: true,
  target: "chrome116",
  logLevel: "warning",
  minify: !bench && !dev,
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
for (const size of ICON_SIZES) fs.copyFileSync(path.join(root, `icons/icon-${size}.png`), path.join(out, `icon-${size}.png`));

// Nom et description : dans la langue de Chrome (fiche du Web Store comprise). Un build de dev
// se reconnaît à son nom dans chrome://extensions.
for (const [locale, messages] of Object.entries(LOCALES)) {
  const dir = path.join(out, "_locales", locale);
  fs.mkdirSync(dir, { recursive: true });
  const named = { ...messages, extName: messages.extName + (dev ? " (dev)" : "") };
  fs.writeFileSync(path.join(dir, "messages.json"), JSON.stringify(Object.fromEntries(Object.entries(named).map(([key, message]) => [key, { message }])), null, 2) + "\n");
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
manifest.version = pkg.version;
// Le Web Store refuse un paquet qui porte une clé : c'est lui qui attribue l'identifiant.
if (store) delete manifest.key;
manifest.host_permissions = [...manifest.host_permissions, ...(bench ? BENCH_HOSTED : []), `${origin}/*`];
if (bench) manifest.content_scripts[0].matches = [...manifest.content_scripts[0].matches, ...BENCH_HOSTED];
manifest.externally_connectable = { matches: [`${origin}/*`] };
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

console.log(`extension ${pkg.version} → ${path.relative(root, out)}/ (Kairo : ${apiBase}${store ? " ; paquet du Web Store" : dev ? " ; dev" : ""})`);
