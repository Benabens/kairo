/** Construit, une fois par lancement, ce que les tests de page injectent ou servent. */
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../..");
export const OUT = path.join(ROOT, "dist-test");

export default async function globalSetup(): Promise<void> {
  const common = {
    bundle: true,
    format: "iife" as const,
    target: "chrome116",
    logLevel: "warning" as const,
    alias: { "@kairo/lib": path.resolve(ROOT, "../app/src/lib") },
    define: { "process.env.NODE_ENV": '"production"' },
  };
  await build({ ...common, entryPoints: [path.join(ROOT, "src/page/kit.ts")], outfile: path.join(OUT, "kit.js") });
  await build({ ...common, entryPoints: [path.join(ROOT, "tests/fixtures/react-form.tsx")], outfile: path.join(OUT, "react-form.js"), jsx: "automatic" });
}
