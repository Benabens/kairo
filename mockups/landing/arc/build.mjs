import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
const r = await build({ entryPoints: ["src/main.js"], bundle: true, minify: true, format: "esm", write: false, target: "es2020", legalComments: "none" });
const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const page = readFileSync("src/page.html", "utf8").replace("/*__BUNDLE__*/", () => js);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/kairo-obsidienne.html", page); // artifact body (no skeleton)
const full = `<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<style>html,body{margin:0}</style>\n</head>\n<body>\n${page}\n</body>\n</html>\n`;
writeFileSync("dist/index.html", full);
console.log("bundle", (js.length / 1024).toFixed(0) + "KB", "page", (full.length / 1024).toFixed(0) + "KB");
