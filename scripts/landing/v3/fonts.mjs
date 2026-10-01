// mockups/landing/v3/assets/fonts.css : Inter (fichier local, sous-ensemble latin variable, OFL) + JetBrains Mono (cache v2 ou Google Fonts)
// en data: URI — ouvertes en double-clic (file://), les polices locales sont refusées par Chrome (origine null).
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const ASSETS = path.join(ROOT, "mockups/landing/v3/assets");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
async function exists(p) { try { await access(p); return true; } catch { return false; } }
async function jetbrains() {
  const cached = path.join(ROOT, "mockups/landing/v2/assets/fonts/jetbrains-mono-latin.woff2");
  if (await exists(cached)) return readFile(cached);
  const css = await (await fetch("https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&display=swap", { headers: { "User-Agent": UA } })).text();
  const block = css.split("@font-face").find((b) => b.includes("U+0000-00FF"));
  const url = block.match(/url\((https:[^)]+\.woff2)\)/)[1];
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  await mkdir(path.join(ASSETS, "fonts"), { recursive: true });
  await writeFile(path.join(ASSETS, "fonts/jetbrains-mono-latin.woff2"), buf);
  return buf;
}
const inter = await readFile(path.join(ROOT, "mockups/landing/assets/inter-latin-wght.woff2"));
const mono = await jetbrains();
const out = `/* GÉNÉRÉ par scripts/landing/v3/fonts.mjs — ne pas éditer. Inter variable latin (OFL, mockups/landing/assets/inter-LICENSE.txt), JetBrains Mono latin (OFL, Google Fonts). */
@font-face{font-family:"Inter";src:url("data:font/woff2;base64,${inter.toString("base64")}") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}
@font-face{font-family:"JetBrains Mono";src:url("data:font/woff2;base64,${mono.toString("base64")}") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
`;
await mkdir(ASSETS, { recursive: true });
await writeFile(path.join(ASSETS, "fonts.css"), out);
console.log("fonts.css", (out.length / 1024).toFixed(0), "Ko (Inter", inter.length, "· JetBrains Mono", mono.length, ")");
