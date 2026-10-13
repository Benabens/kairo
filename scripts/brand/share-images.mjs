// Images de partage, rendues depuis le lockup vectoriel (docs/brand/kairo-lockup.svg) :
//   app/public/logo/og.png              1200 × 630   Open Graph / Twitter de l'app (app/src/app/layout.tsx)
//   docs/brand/github-social-preview.png 1280 × 640   « Social preview » du dépôt GitHub (à charger à la main dans Settings)
// Aucune dépendance : Chrome headless (--screenshot) sur une page HTML écrite dans un dossier temporaire ;
// la police (Overused Grotesk, OFL, docs/brand/fonts) et le SVG sont en ligne dans la page (file:// ne charge rien d'externe).
//   node scripts/brand/share-images.mjs          (CHROME=… pour un autre binaire)
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from "fs";
import { execFileSync } from "child_process";
import { resolve, dirname, join } from "path";
import { tmpdir } from "os";
import { fileURLToPath } from "url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const font = readFileSync(resolve(ROOT, "docs/brand/fonts/overused-grotesk-vf.woff2")).toString("base64");
const lockup = readFileSync(resolve(ROOT, "docs/brand/kairo-lockup.svg"), "utf8").replace("<svg ", '<svg class="lockup" ');

// Couleurs de l'app (tokens.css / favicon) : fond #0a0b0e, encre #edeef2, encre secondaire, tertiaire.
const page = ({ w, h, lockupH, tagline, line }) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
@font-face{font-family:"Overused Grotesk";font-weight:300 900;src:url(data:font/woff2;base64,${font}) format("woff2")}
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:#0a0b0e}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;color:#edeef2;font-family:"Overused Grotesk",system-ui,sans-serif;font-feature-settings:"ss01"}
.lockup{height:${lockupH}px;width:auto;color:#edeef2;display:block}
p{margin:0}
.tagline{margin-top:${Math.round(lockupH * 0.46)}px;font-size:${Math.round(lockupH * 0.3)}px;font-weight:500;letter-spacing:-0.02em;color:#c9ccd6}
.rule{width:${Math.round(w * 0.3)}px;height:1px;background:#2a2d38;margin:${Math.round(lockupH * 0.26)}px 0}
.line{font-size:${Math.round(lockupH * 0.16)}px;font-weight:450;letter-spacing:0.01em;color:#7c8192}
</style></head><body>${lockup}<p class="tagline">${tagline}</p><div class="rule"></div><p class="line">${line}</p></body></html>`;

const JOBS = [
  { out: "app/public/logo/og.png", w: 1200, h: 630, lockupH: 168, tagline: "Le bon stage, au bon moment.", line: "app.kairocareer.app" },
  { out: "docs/brand/github-social-preview.png", w: 1280, h: 640, lockupH: 176, tagline: "Le bon stage, au bon moment.", line: "Career CRM · kairocareer.app" },
];

const dir = mkdtempSync(join(tmpdir(), "kairo-share-"));
try {
  for (const job of JOBS) {
    const html = join(dir, "page.html"), png = join(dir, "shot.png");
    writeFileSync(html, page(job));
    execFileSync(CHROME, [
      "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--no-first-run", "--no-default-browser-check",
      `--user-data-dir=${join(dir, "profile")}`, `--window-size=${job.w},${job.h}`, `--screenshot=${png}`, "--virtual-time-budget=2000",
      `file://${html}`,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    copyFileSync(png, resolve(ROOT, job.out));
    console.log(`écrit ${job.out} (${job.w}×${job.h})`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
