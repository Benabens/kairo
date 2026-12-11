import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { SERVER_INFO } from "../../bootstrap.js";
import { KAIRO_ICONS } from "../../kairo/ressources.js";
import { darkOpaque, readIco, readPng } from "../../testing/png.js";
import { loadIcons, PUBLIC_FILES } from "./icons.js";

const MCP = new URL("../../../", import.meta.url);
const ORIGIN = "https://mcp.kairocareer.app";

function assertFullBleed(file: string, buf: Buffer, size?: number): void {
  const png = readPng(buf);
  assert.equal(png.width, png.height, `${file} : carré`);
  if (size !== undefined) assert.equal(png.width, size, `${file} : taille`);
  for (const c of png.corners) assert.ok(darkOpaque(c), `${file} : coin ${c.join(",")} (blanc ou transparent)`);
}

describe("icônes : fond plein, aucun coin blanc ni transparent", () => {
  it("chaque fichier public est présent (aucun 404 silencieux)", () => {
    const icons = loadIcons();
    assert.deepEqual([...icons.keys()].sort(), Object.keys(PUBLIC_FILES).sort());
  });

  it("PNG et ICO de mcp/public : carrés, quatre coins sombres et opaques", () => {
    for (const [path, [file, type]] of Object.entries(PUBLIC_FILES)) {
      const buf = readFileSync(new URL(`public/${file}`, MCP));
      if (type === "image/png") assertFullBleed(file, buf, Number(/-(\d+)\.png$/.exec(file)?.[1] ?? 180));
      if (type === "image/x-icon") {
        const sizes = readIco(buf).map((p) => {
          assert.equal(p.width, p.height, `${path} : carré`);
          for (const c of p.corners) assert.ok(darkOpaque(c), `${path} ${p.width} px : coin ${c.join(",")}`);
          return p.width;
        });
        assert.deepEqual(sizes, [16, 32, 48]);
      }
      if (type === "image/svg+xml") {
        const svg = buf.toString("utf8");
        assert.match(svg, /<rect width="96" height="96" fill="#0a0b0e"\/>/, "fond plein, sans rx");
        assert.doesNotMatch(svg, /currentColor|mask=|<script/i);
      }
    }
  });

  it("serverInfo.icons, ressources et prompts : URL servies, mimeType et sizes exacts", () => {
    assert.deepEqual(SERVER_INFO.icons, KAIRO_ICONS);
    const byPath = new Map(Object.entries(PUBLIC_FILES));
    for (const icon of KAIRO_ICONS) {
      assert.ok(icon.src.startsWith(`${ORIGIN}/`), icon.src);
      const entry = byPath.get(icon.src.slice(ORIGIN.length));
      assert.ok(entry, `${icon.src} non servi`);
      assert.equal(icon.mimeType, entry[1]);
      if (icon.mimeType === "image/png") {
        const png = readPng(readFileSync(new URL(`public/${entry[0]}`, MCP)));
        assert.deepEqual(icon.sizes, [`${png.width}x${png.height}`]);
      } else assert.deepEqual(icon.sizes, ["any"]);
    }
    assert.ok(KAIRO_ICONS.some((i) => i.sizes[0] === "48x48") && KAIRO_ICONS.some((i) => i.sizes[0] === "512x512"));
  });

  it("paquet ChatGPT et PWA de l'app : mêmes règles", () => {
    assertFullBleed("logo.png", readFileSync(new URL("openai/package/assets/logo.png", MCP)), 1024);
    assertFullBleed("composer-icon.png", readFileSync(new URL("openai/package/assets/composer-icon.png", MCP)), 256);
    for (const n of [192, 512]) assertFullBleed(`app icon-${n}`, readFileSync(new URL(`../app/public/logo/icon-${n}.png`, MCP)), n);
  });

  it("la page d'accueil déclare les icônes (service de favicons)", () => {
    const html = readFileSync(new URL("public/index.html", MCP), "utf8");
    for (const href of ["/favicon.ico", "/icon.svg", "/icon-192.png", "/apple-touch-icon.png"])
      assert.ok(html.includes(`href="${href}"`), href);
    assert.doesNotMatch(html, /<script/i);
  });
});
