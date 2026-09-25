// Génère mockups/landing/assets/inline.css : police Inter + masques (trou, bord bas) en data: URI.
// Pourquoi : ouvert en double-clic (file://), Chrome fait des requêtes CORS pour les polices et les
// mask-image et les refuse (origine « null ») ; les data: URI sont autorisées. Les <img>, <picture> et
// background-image restent des fichiers relatifs (requêtes no-cors, acceptées).
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(HERE, "../../mockups/landing/assets");
const b64 = async (name) => (await readFile(path.join(ASSETS, name))).toString("base64");

const font = await b64("inter-latin-wght.woff2");
const hole = await b64("hole-mask.webp");
const edge = await b64("edge-mask.webp");
const css = `/* GÉNÉRÉ par scripts/landing/inline.mjs — ne pas éditer à la main.
   Police et masques en data: URI : depuis file:// (double-clic), Chrome charge les polices et les
   mask-image en mode CORS et les refuse (origine null). Tout le reste vit dans hero.html. */
@font-face {
  font-family: "Inter";
  src: url("data:font/woff2;base64,${font}") format("woff2");
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}
.cavity { -webkit-mask-image: url("data:image/webp;base64,${hole}"); mask-image: url("data:image/webp;base64,${hole}"); }
.paper {
  -webkit-mask-image: linear-gradient(#000, #000), url("data:image/webp;base64,${edge}");
  mask-image: linear-gradient(#000, #000), url("data:image/webp;base64,${edge}");
}
`;
await writeFile(path.join(ASSETS, "inline.css"), css);
console.log(`inline.css: ${(css.length / 1024).toFixed(0)} Ko (police ${(font.length / 1024).toFixed(0)} + masques ${((hole.length + edge.length) / 1024).toFixed(0)} Ko en base64)`);
