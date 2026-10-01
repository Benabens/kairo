// Bundle IIFE de la scène (three 0.186 depuis scripts/render-object/node_modules) → mockups/landing/v2/assets/stele3d.js
// IIFE et non module : un <script type="module"> local est refusé par Chrome depuis file:// (CORS, origine null).
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const esbuild = require(path.join(ROOT, "scripts/render-object/node_modules/esbuild"));
const result = await esbuild.build({
  entryPoints: [path.join(HERE, "scene.js")],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["chrome110", "safari16", "firefox115"],
  nodePaths: [path.join(ROOT, "scripts/render-object/node_modules")],
  outfile: path.join(ROOT, "mockups/landing/v2/assets/stele3d.js"),
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
});
const out = Object.entries(result.metafile.outputs)[0];
console.log("stele3d.js", (out[1].bytes / 1024).toFixed(0), "Ko");
