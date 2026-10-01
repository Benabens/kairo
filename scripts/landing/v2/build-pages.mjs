// Assemble mockups/landing/v2/*.html à partir de scripts/landing/v2/pages/*.html + partials/ + data.json + calibrate.json.
// Syntaxe : {{include:fichier}} (partials/), {{block:sources|log|decisions|struck}}, {{lockup:id}}, {{run.x}}, {{db.x}}, {{cal.x}}, {{num}}, {{name}}, {{title}}.
import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const OUT = path.join(ROOT, "mockups/landing/v2");
const data = JSON.parse(await readFile(path.join(HERE, "data.json"), "utf8"));
let cal = {};
try { cal = JSON.parse(await readFile(path.join(OUT, "assets/calibrate.json"), "utf8")); } catch {}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n) => new Intl.NumberFormat("fr-CH").format(n).replace(/ | |'/g, " ");

// Lockup Kairo n°16 (brand.tsx), currentColor, hauteur pilotée par le CSS.
const WORD_KA = "M7.48 0L2.60 0L2.60-28.92L7.48-28.92L7.48-12.08L15.04-21.04L20.76-21.04L13.72-12.88L21.16 0L15.56 0L10.60-9.32L7.48-6.32L7.48 0ZM28.72 0.48L28.72 0.48Q27.84 0.48 26.70 0.26Q25.56 0.04 24.50-0.56Q23.44-1.16 22.76-2.34Q22.08-3.52 22.08-5.44L22.08-5.44Q22.08-8.32 23.76-9.90Q25.44-11.48 28.40-12.12Q31.36-12.76 35.20-12.76L35.20-12.76L35.20-14.48Q35.20-15.84 34.54-16.76Q33.88-17.68 31.68-17.68L31.68-17.68Q29.44-17.68 28.66-16.92Q27.88-16.16 27.88-15.36L27.88-15.36L27.88-14.80L23.16-14.80Q23.12-15 23.12-15.20Q23.12-15.40 23.12-15.68L23.12-15.68Q23.12-18.40 25.48-19.96Q27.84-21.52 31.64-21.52L31.64-21.52Q35.92-21.52 38-19.76Q40.08-18 40.08-14.84L40.08-14.84L40.08-4.92Q40.08-4.16 40.52-3.84Q40.96-3.52 41.48-3.52L41.48-3.52L42.76-3.52L42.76-0.16Q42.36 0 41.60 0.22Q40.84 0.44 39.72 0.44L39.72 0.44Q38.16 0.44 37.10-0.32Q36.04-1.08 35.68-2.40L35.68-2.40L35.44-2.40Q34.40-1.12 32.80-0.32Q31.20 0.48 28.72 0.48ZM30.20-3.52L30.20-3.52Q32.60-3.52 33.90-4.88Q35.20-6.24 35.20-8.44L35.20-8.44L35.20-9.40Q33-9.40 31.14-9.12Q29.28-8.84 28.18-8.08Q27.08-7.32 27.08-5.92L27.08-5.92Q27.08-4.80 27.86-4.16Q28.64-3.52 30.20-3.52Z";
const WORD_RO = "M7.48 0L2.60 0L2.60-21.04L6.68-21.04L7.08-17.72L7.36-17.72Q7.92-19.24 9.02-20.38Q10.12-21.52 12.08-21.52L12.08-21.52Q12.72-21.52 13.26-21.40Q13.80-21.28 14.08-21.16L14.08-21.16L14.08-16.56L12.60-16.56Q7.48-16.56 7.48-10.84L7.48-10.84L7.48 0ZM26.04 0.48L26.04 0.48Q20.88 0.48 18.26-2.18Q15.64-4.84 15.64-10.52L15.64-10.52Q15.64-16.20 18.26-18.86Q20.88-21.52 26.04-21.52L26.04-21.52Q31.24-21.52 33.84-18.86Q36.44-16.20 36.44-10.52L36.44-10.52Q36.44-4.84 33.84-2.18Q31.24 0.48 26.04 0.48ZM26.04-3.52L26.04-3.52Q28.92-3.52 30.16-5.18Q31.40-6.84 31.40-10.24L31.40-10.24L31.40-10.80Q31.40-14.16 30.16-15.84Q28.92-17.52 26.04-17.52L26.04-17.52Q23.16-17.52 21.92-15.84Q20.68-14.16 20.68-10.80L20.68-10.80L20.68-10.24Q20.68-6.84 21.92-5.18Q23.16-3.52 26.04-3.52Z";
function lockup(id) {
  return `<svg viewBox="0 0 215 94" width="50" height="22" fill="currentColor" aria-hidden="true" focusable="false"><defs><mask id="kairo-cut-${id}"><rect width="96" height="96" fill="#fff"/><circle cx="48" cy="25" r="8" fill="#000"/><rect x="43.5" y="39" width="9" height="12" rx="4.5" fill="#000"/><rect x="43.5" y="57" width="9" height="22" rx="4.5" fill="#000"/></mask></defs><g transform="translate(24,24)"><g transform="scale(0.4792)"><rect width="96" height="96" rx="22" mask="url(#kairo-cut-${id})"/></g><g><path transform="translate(68,36)" d="${WORD_KA}"/><circle cx="119.98" cy="9" r="4"/><rect x="117.46" y="16" width="5" height="6" rx="2.5"/><rect x="117.46" y="25" width="5" height="11" rx="2.5"/><path transform="translate(128.97,36)" d="${WORD_RO}"/></g></g></svg>`;
}

const bgPicture = (key) => cal[`bg-${key}`] ? `<picture class="scene-bg"><source type="image/avif" srcset="assets/bg-${key}-1x.avif 1600w, assets/bg-${key}-2x.avif 2560w" sizes="100vw"><source type="image/webp" srcset="assets/bg-${key}-1x.webp 1600w, assets/bg-${key}-2x.webp 2560w" sizes="100vw"><img src="assets/bg-${key}-1x.webp" width="${cal[`bg-${key}`].sizes["1x"][0]}" height="${cal[`bg-${key}`].sizes["1x"][1]}" alt="" fetchpriority="high" decoding="async"></picture>` : "";
const blocks = {
  bgv2: () => bgPicture("v2"),
  bgv3: () => bgPicture("v3"),
  sources: () => `<ul class="sources">${data.sources.map(([name, , n]) => `<li class="src"><span>${esc(name)}</span><small>${fmt(n)}</small></li>`).join("")}</ul>`,
  sourcesInline: () => data.sources.map(([name]) => `<span class="frieze-item">${esc(name)}</span>`).join(""),
  log: () => data.log.map((l) => `<div class="log-line${l.cls ? " " + l.cls : ""}"><span class="log-t">${l.t}</span><span class="log-x">${l.x}</span></div>`).join("\n"),
  decisions: () => data.decisions.map((d) => {
    const chip = d.kind === "keep" ? `<span class="chip chip-keep">Gardé <b>${d.score}</b></span>` : d.kind === "drop" ? `<span class="chip chip-drop">Écarté</span>` : `<span class="chip">Sous l’horizon <b>${d.score}</b></span>`;
    const meta = [d.company, d.location].filter(Boolean).map(esc).join(" · ");
    return `<li class="dec is-${d.kind}">${chip}<div><div class="dec-title">${esc(d.title)}</div><div class="dec-meta">${meta}</div></div><p class="dec-reason">${esc(d.reason)}</p></li>`;
  }).join("\n"),
  decisionsShort: () => {
    const keep = data.decisions.filter((d) => d.kind === "keep").slice(0, 3), drop = data.decisions.filter((d) => d.kind === "drop").slice(0, 1), low = data.decisions.filter((d) => d.kind === "low").slice(0, 2);
    return [...keep, ...drop, ...low].map((d) => {
      const chip = d.kind === "keep" ? `<span class="chip chip-keep">Gardé <b>${d.score}</b></span>` : d.kind === "drop" ? `<span class="chip chip-drop">Écarté</span>` : `<span class="chip">Sous l’horizon <b>${d.score}</b></span>`;
      return `<li class="dec is-${d.kind}">${chip}<div><div class="dec-title">${esc(d.title)} <span class="dec-co">· ${esc(d.company)}</span></div><div class="dec-why">${esc(d.reason)}</div></div></li>`;
    }).join("\n");
  },
  struck: () => data.struck.map((s, i) => `<li class="strike" data-i="${i}"><span class="strike-score">${s.score}</span><span class="strike-title">${esc(s.title)}<small>${esc(s.company)}</small></span><span class="strike-reason">${esc(s.reason)}</span></li>`).join("\n"),
};

async function render(name, vars) {
  const src = await readFile(path.join(HERE, "pages", name), "utf8");
  const expand = async (text, depth = 0) => {
    if (depth > 4) return text;
    let out = text;
    for (const m of [...out.matchAll(/\{\{include:([^}]+)\}\}/g)]) {
      const part = await readFile(path.join(HERE, "partials", m[1].trim()), "utf8");
      out = out.replace(m[0], await expand(part, depth + 1));
    }
    out = out.replace(/\{\{block:(\w+)\}\}/g, (_, k) => blocks[k]?.() ?? `<!-- bloc inconnu ${k} -->`);
    out = out.replace(/\{\{lockup:(\w+)\}\}/g, (_, id) => lockup(id));
    out = out.replace(/\{\{(run|db|cal)\.([\w.-]+)\}\}/g, (_, ns, key) => {
      const root = ns === "cal" ? cal : data[ns];
      const v = key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), root);
      return v == null ? `<!-- ${ns}.${key} ? -->` : String(v);
    });
    const extra = { bgv2_class: cal["bg-v2"] ? " has-bg" : "", bgv3_class: cal["bg-v3"] ? " has-bg" : "", bgv2_layer: "", bgv2_note: cal["bg-v2"] ? " (image kairo-bg-v2 étalonnée)" : " procédurale (kairo-bg-v2 non livrée)", bgv3_note: cal["bg-v3"] ? " (image kairo-bg-v3 étalonnée)" : " procédurale (kairo-bg-v3 non livrée)", ...vars };
    out = out.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in extra ? extra[k] : `{{${k}}}`));
    return out;
  };
  const html = await expand(src);
  const outPath = path.join(OUT, name);
  await writeFile(outPath, html);
  const leftovers = [...html.matchAll(/\{\{[^}]+\}\}|<!-- (?:run|db|cal)\.[^ ]+ \? -->/g)].map((m) => m[0]);
  console.log(`${name}: ${(html.length / 1024).toFixed(0)} Ko${leftovers.length ? " — NON RÉSOLU : " + leftovers.join(", ") : ""}`);
}

const PAGES = {
  "01-stele.html": { num: "01", name: "Stèle", title: "Kairo — 01 · Stèle" },
  "02-cannelures.html": { num: "02", name: "Cannelures", title: "Kairo — 02 · Cannelures" },
  "03-kairos.html": { num: "03", name: "Kairos", title: "Kairo — 03 · Kairos" },
  "04-meandre.html": { num: "04", name: "Méandre", title: "Kairo — 04 · Méandre" },
  "index.html": { num: "v2", name: "Comparatif", title: "Kairo — maquettes de landing v2" },
};
const only = process.argv.slice(2);
const present = new Set(await readdir(path.join(HERE, "pages")));
for (const [name, vars] of Object.entries(PAGES)) {
  if (only.length && !only.includes(name)) continue;
  if (!present.has(name)) continue;
  await render(name, vars);
}
