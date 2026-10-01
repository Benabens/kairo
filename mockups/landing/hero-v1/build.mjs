import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
const FS = "node_modules/@fontsource/";
const ONLY = process.env.FACES ? process.env.FACES.split(",") : null;
const faces0 = [
  ["Manrope", 300, FS + "manrope/files/manrope-latin-300-normal.woff2"],
  ["Manrope", 400, FS + "manrope/files/manrope-latin-400-normal.woff2"],
  ["Manrope", 500, FS + "manrope/files/manrope-latin-500-normal.woff2"],
  ["Switzer", 300, "fonts/switzer-300.woff2"],
  ["Switzer", 400, "fonts/switzer-400.woff2"],
  ["Switzer", 500, "fonts/switzer-500.woff2"],
  ["Satoshi", 300, "fonts/satoshi-300.woff2"],
  ["Satoshi", 400, "fonts/satoshi-400.woff2"],
  ["Satoshi", 500, "fonts/satoshi-500.woff2"],
  ["JetBrains Mono", 400, FS + "jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2"],
];
const faces = ONLY ? faces0.filter(([f]) => ONLY.includes(f)) : faces0;
const css = faces.map(([f, w, p]) => `@font-face{font-family:"${f}";font-weight:${w};font-style:normal;font-display:swap;src:url(data:font/woff2;base64,${readFileSync(p).toString("base64")}) format("woff2")}`).join("\n");
const r = await build({ entryPoints: ["src/main.js"], bundle: true, minify: true, format: "esm", write: false, target: "es2020", legalComments: "none" });
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const page = readFileSync(process.env.SRC || "src/page.html", "utf8").replace("/*__FONTS__*/", () => css).replace("/*__BUNDLE__*/", () => js);
mkdirSync("dist", { recursive: true });
writeFileSync(process.env.OUT_A || "dist/kairo-typo.html", page);
writeFileSync(process.env.OUT_B || "dist/index.html", `<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<style>html,body{margin:0}</style>\n</head>\n<body>\n${page}\n</body>\n</html>\n`);
console.log("page", (page.length / 1024).toFixed(0) + "KB");
