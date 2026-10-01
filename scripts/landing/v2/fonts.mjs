// Génère mockups/landing/v2/assets/fonts.css : Inter (fichier local, sous-ensemble latin, OFL), JetBrains Mono
// et Bodoni Moda (téléchargés depuis Google Fonts, sous-ensemble latin) en data: URI.
// Pourquoi data: URI : ouvertes en double-clic (file://), les polices locales sont refusées par Chrome (CORS, origine null).
// Usage : node scripts/landing/v2/fonts.mjs   (réseau requis pour JetBrains Mono / Bodoni Moda ; met en cache dans assets/fonts/)
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const ASSETS = path.join(ROOT, "mockups/landing/v2/assets");
const CACHE = path.join(ASSETS, "fonts");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const LATIN = "U+0000-00FF";

const WANT = [
  { family: "JetBrains Mono", query: "JetBrains+Mono:wght@400..700", css: "font-weight: 400 700;" },
  { family: "Bodoni Moda", query: "Bodoni+Moda:opsz,wght@6..96,400..700", css: "font-weight: 400 700;" },
];

async function exists(p) { try { await access(p); return true; } catch { return false; } }

async function fetchLatin(spec) {
  const file = path.join(CACHE, `${spec.family.toLowerCase().replace(/\s+/g, "-")}-latin.woff2`);
  if (await exists(file)) return readFile(file);
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${spec.query}&display=swap`, { headers: { "User-Agent": UA } })).text();
  const blocks = css.split("@font-face").filter((b) => b.includes(spec.family) && b.includes(LATIN));
  if (!blocks.length) throw new Error(`sous-ensemble latin introuvable pour ${spec.family}`);
  const url = blocks[0].match(/url\((https:[^)]+\.woff2)\)/)[1];
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, buf);
  return buf;
}

const inter = await readFile(path.join(ROOT, "mockups/landing/assets/inter-latin-wght.woff2"));
let out = `/* GÉNÉRÉ par scripts/landing/v2/fonts.mjs — ne pas éditer à la main.
   Inter : sous-ensemble latin variable (OFL, mockups/landing/assets/inter-LICENSE.txt).
   JetBrains Mono, Bodoni Moda : sous-ensembles latin de Google Fonts (OFL), en data: URI pour file://. */
@font-face { font-family: "Inter"; src: url("data:font/woff2;base64,${inter.toString("base64")}") format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }
`;
const sizes = { inter: inter.length };
for (const spec of WANT) {
  const buf = await fetchLatin(spec);
  sizes[spec.family] = buf.length;
  out += `@font-face { font-family: "${spec.family}"; src: url("data:font/woff2;base64,${buf.toString("base64")}") format("woff2"); ${spec.css} font-style: normal; font-display: swap; unicode-range: ${LATIN}, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD; }\n`;
}
await writeFile(path.join(ASSETS, "fonts.css"), out);
console.log("fonts.css", (out.length / 1024).toFixed(0), "Ko", JSON.stringify(sizes));
