/** Construit, une fois par lancement, ce que les tests de page injectent ou servent. */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../..");
export const OUT = path.join(ROOT, "dist-test");

/** Toute entrée de test du script de page : `kit.ts`, `<module>.kit.ts` et `<module>/kit.ts` sous `src/page`. */
function kitEntries(): Record<string, string> {
  const page = path.join(ROOT, "src/page");
  const out: Record<string, string> = { kit: path.join(page, "kit.ts") };
  for (const f of fs.readdirSync(page).filter((n) => n.endsWith(".kit.ts"))) out[`kit-${f.slice(0, -7)}`] = path.join(page, f);
  for (const dir of fs.readdirSync(page, { withFileTypes: true })) {
    const entry = path.join(page, dir.name, "kit.ts");
    if (dir.isDirectory() && fs.existsSync(entry)) out[`kit-${dir.name}`] = entry;
  }
  return out;
}

/** Toute fixture React : `tests/fixtures/<nom>.tsx` → `dist-test/<nom>.js`. */
function fixtureEntries(): Record<string, string> {
  const dir = path.join(ROOT, "tests/fixtures");
  return Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith(".tsx")).map((f) => [f.slice(0, -4), path.join(dir, f)]));
}

export default async function globalSetup(): Promise<void> {
  const common = {
    bundle: true,
    format: "iife" as const,
    target: "chrome116",
    logLevel: "warning" as const,
    alias: { "@kairo/lib": path.resolve(ROOT, "../app/src/lib") },
    define: { "process.env.NODE_ENV": '"production"' },
    outdir: OUT,
  };
  await build({ ...common, entryPoints: kitEntries() });
  await build({ ...common, entryPoints: fixtureEntries(), jsx: "automatic" });
}
