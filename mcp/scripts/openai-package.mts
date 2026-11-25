/**
 * Paquet de dépôt de Kairo dans l'annuaire d'apps ChatGPT (platform.openai.com/plugins).
 *
 *   npm run openai:package
 *
 * 1. redessine les icônes (`scripts/openai-icons.mts`) ;
 * 2. vérifie `openai/package/plugin.json` (limites du dépôt, `src/openai/manifest.ts`) et refuse tout
 *    fichier qui ressemble à un secret ;
 * 3. écrit `openai/annotations.md` : les trois annotations de chaque outil servi en HTTP, avec leur
 *    justification (à coller dans le portail, `justification_required`) ;
 * 4. zippe le CONTENU de `openai/package/` (plugin.json et mcp.json à la racine de l'archive) dans
 *    `openai/dist/kairo-career-<version>.zip` (ignoré par git).
 * Aucun secret : l'OAuth passe par l'enregistrement dynamique, rien à saisir dans le paquet.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverRegistry } from "../src/core/registry.js";
import { justify } from "../src/openai/justifications.js";
import { manifestProblems, type PluginManifest } from "../src/openai/manifest.js";
import { ICONS, renderIcon } from "./openai-icons.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "openai");
const PKG = join(ROOT, "package");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

// 1. Icônes.
for (const [name, size] of Object.entries(ICONS)) writeFileSync(join(PKG, "assets", name), renderIcon(size));

// 2. Manifeste et secrets.
const manifest = JSON.parse(readFileSync(join(PKG, "plugin.json"), "utf8")) as PluginManifest;
const problems = manifestProblems(manifest);
if (problems.length) {
  console.error(`plugin.json non conforme :\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
const all = files(PKG);
for (const f of all) {
  const rel = relative(PKG, f);
  if (rel.split("/").some((part) => part.startsWith("."))) throw new Error(`fichier caché refusé dans le paquet : ${rel}`);
  if (/\.(json|md)$/.test(f) && /sb_secret_|service_role|"password"|client_secret"\s*:|eyJ[A-Za-z0-9_-]{20,}/.test(readFileSync(f, "utf8"))) {
    throw new Error(`secret possible dans ${rel}`);
  }
}

// 3. Annotations justifiées (outils servis en HTTP, ceux que voit ChatGPT).
const registry = await discoverRegistry();
const http = registry.tools.filter((t) => !t.transports || t.transports.includes("http-bearer"));
const yes = (b: boolean) => (b ? "true" : "false");
const cell = (s: string) => s.replaceAll("|", "\\|");
const rows = http.map((t) => {
  const j = justify(t);
  const a = t.annotations;
  return `| \`${t.name}\` | ${cell(t.title)} | ${yes(a.readOnlyHint)} — ${cell(j.readOnlyHint)} | ${yes(a.destructiveHint)} — ${cell(j.destructiveHint)} | ${yes(a.openWorldHint)} — ${cell(j.openWorldHint)} |`;
});
const reads = http.filter((t) => t.annotations.readOnlyHint).length;
const destructive = http.filter((t) => t.annotations.destructiveHint).length;
writeFileSync(
  join(ROOT, "annotations.md"),
  [
    "# Annotations des outils (généré par `npm run openai:package`, ne pas éditer)",
    "",
    `${http.length} outils servis en HTTP : ${reads} en lecture, ${http.length - reads} en écriture dont ${destructive} destructifs.`,
    "Justifications en anglais, à coller dans le portail. Source : `src/openai/justifications.ts`.",
    "",
    "| Tool | Title | readOnlyHint | destructiveHint | openWorldHint |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n"),
);

// 4. Archive.
const dist = join(ROOT, "dist");
mkdirSync(dist, { recursive: true });
const zip = join(dist, `kairo-career-${manifest.version}.zip`);
rmSync(zip, { force: true });
execFileSync("zip", ["-X", "-q", "-r", zip, "plugin.json", "mcp.json", "assets"], { cwd: PKG });
const listing = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
console.log(`${relative(process.cwd(), zip)} — ${statSync(zip).size} octets`);
for (const entry of listing) console.log(`  ${entry}`);
console.log(`openai/annotations.md — ${http.length} outils (${reads} lecture, ${destructive} destructifs)`);
