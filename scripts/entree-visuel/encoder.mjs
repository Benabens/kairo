// node encoder.mjs <rendu.png> <sortie.webp> <largeur> <qualité>
import { createRequire } from "node:module";
const sharp = createRequire(new URL("../../app/package.json", import.meta.url))("sharp");
const [src, out, w, q] = process.argv.slice(2);
const { data, info } = await sharp(src).resize({ width: +w }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
// Un grain d'un ou deux pas, le même sur les trois canaux : sans lui, les dégradés sombres font des paliers.
let s = 7;
for (let i = 0; i < data.length; i += 3) {
  s = (s * 1103515245 + 12345) & 0x7fffffff;
  const n = ((s >> 16) % 5) - 2;
  for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, data[i + k] + n));
}
// Pas `raw: info` : après un redimensionnement il porte `premultiplied`, et les couleurs sortent fausses.
const { width, height, channels } = info;
await sharp(data, { raw: { width, height, channels } }).webp({ quality: +q, effort: 6, smartSubsample: true }).toFile(out);
