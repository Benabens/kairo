/**
 * Icônes Kairo pour les clients (serveur MCP, paquet ChatGPT, PWA de l'app), tirées du logo v9 « maison »
 * (viewBox 96 : i-comète #edeef2 sur #0a0b0e) sans dépendance : rastérisé ici, suréchantillonné 4×4, encodé
 * en PNG (zlib) et en ICO (PNG embarqués).
 *
 * Fond PLEIN bord à bord, sans canal alpha : le client arrondit lui-même. Un carré arrondi à coins
 * transparents finit avec des coins blancs dès qu'un client le pose sur du blanc ou l'aplatit (capture de
 * claude.ai du 11/12). Le glyphe tient dans le cercle de rayon 0,4 (zone sûre d'une icône « maskable »).
 *
 *   npm run icons   → mcp/public/*, mcp/openai/package/assets/*, app/public/logo/icon-{192,512}.png
 *
 * Le logo change dans l'app : reporter ses formes dans `GLYPH` (mêmes coordonnées que le SVG), relancer.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

type Rgb = [number, number, number];
type Shape = { kind: "rrect"; x: number; y: number; w: number; h: number; r: number } | { kind: "circle"; cx: number; cy: number; r: number };

export const BG: Rgb = [0x0a, 0x0b, 0x0e];
export const INK: Rgb = [0xed, 0xee, 0xf2];
export const GLYPH: Shape[] = [
  { kind: "circle", cx: 48, cy: 25, r: 8 },
  { kind: "rrect", x: 43.5, y: 39, w: 9, h: 12, r: 4.5 },
  { kind: "rrect", x: 43.5, y: 57, w: 9, h: 22, r: 4.5 },
];

function inside(s: Shape, x: number, y: number): boolean {
  if (s.kind === "circle") return (x - s.cx) ** 2 + (y - s.cy) ** 2 <= s.r ** 2;
  if (x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) return false;
  const dx = Math.max(s.x + s.r - x, 0, x - (s.x + s.w - s.r));
  const dy = Math.max(s.y + s.r - y, 0, y - (s.y + s.h - s.r));
  return dx * dx + dy * dy <= s.r * s.r;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** PNG RGB (sans alpha) carré de `size` px : fond plein, glyphe lissé par couverture. */
export function renderIcon(size: number, samples = 4): Buffer {
  const scale = 96 / size;
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(size * stride);
  const n = samples * samples;
  for (let py = 0; py < size; py++) {
    raw[py * stride] = 0; // filtre « None »
    for (let px = 0; px < size; px++) {
      let ink = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) * scale;
          const y = (py + (sy + 0.5) / samples) * scale;
          if (GLYPH.some((s) => inside(s, x, y))) ink += 1;
        }
      }
      const o = py * stride + 1 + px * 3;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] + ((INK[c] - BG[c]) * ink) / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** ICO à PNG embarqués (Vista+ et tous les navigateurs), une image par taille. */
export function renderIco(sizes: number[] = [16, 32, 48]): Buffer {
  const pngs = sizes.map((s) => renderIcon(s));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2); // type icône
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head[e] = s >= 256 ? 0 : s;
    head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4); // plans
    head.writeUInt16LE(24, e + 6); // bits par pixel
    head.writeUInt32LE(pngs[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([head, ...pngs]);
}

const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** Même dessin en SVG (fond plein, aucun coin transparent). */
export function renderSvg(): string {
  const shapes = GLYPH.map((s) =>
    s.kind === "circle"
      ? `    <circle cx="${s.cx}" cy="${s.cy}" r="${s.r}"/>`
      : `    <rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r}"/>`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" role="img" aria-label="Kairo">`,
    `  <!-- Généré par mcp/scripts/icons.mts : fond plein bord à bord, le client arrondit lui-même. -->`,
    `  <rect width="96" height="96" fill="${hex(BG)}"/>`,
    `  <g fill="${hex(INK)}">`,
    ...shapes,
    "  </g>",
    "</svg>",
    "",
  ].join("\n");
}

/** Tailles PNG de `mcp/public/icon-<n>.png`, annoncées dans `serverInfo.icons`. */
export const PUBLIC_PNG_SIZES = [48, 96, 192, 512] as const;
/** Paquet ChatGPT (le portail veut des carrés de 48 à 4096 px, < 5 Mio). */
export const ICONS = { "logo.png": 1024, "composer-icon.png": 256 } as const;

const MCP = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Chaque fichier écrit, chemin relatif au dépôt → contenu. */
export function iconFiles(): Record<string, Buffer | string> {
  const out: Record<string, Buffer | string> = {};
  for (const s of PUBLIC_PNG_SIZES) out[`mcp/public/icon-${s}.png`] = renderIcon(s);
  out["mcp/public/apple-touch-icon.png"] = renderIcon(180);
  out["mcp/public/favicon.ico"] = renderIco();
  out["mcp/public/icon.svg"] = renderSvg();
  for (const [name, size] of Object.entries(ICONS)) out[`mcp/openai/package/assets/${name}`] = renderIcon(size);
  // PWA de l'app (écran d'accueil Android : une icône à coins transparents y est posée sur un disque blanc).
  for (const s of [192, 512]) out[`app/public/logo/icon-${s}.png`] = renderIcon(s);
  return out;
}

export function writeIcons(): string[] {
  const repo = join(MCP, "..");
  return Object.entries(iconFiles()).map(([rel, body]) => {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), body);
    return rel;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const rel of writeIcons()) console.log(rel);
}
