/**
 * Icônes du paquet ChatGPT, tirées du logo v9 « maison » (`public/icon.svg`, viewBox 96) sans dépendance :
 * le dessin (stèle arrondie #0a0b0e, i-comète #edeef2) est rastérisé ici, suréchantillonné 4×4, puis
 * encodé en PNG (zlib). Le portail veut des carrés de 48 à 4096 px (developers.openai.com/plugins, 24/11).
 *
 *   npx tsx scripts/openai-icons.mts   → openai/package/assets/{logo.png,composer-icon.png}
 *
 * Le logo change dans l'app : reporter ses formes dans `SHAPES` (mêmes coordonnées que le SVG).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

type Rgb = [number, number, number];
type Shape = { kind: "rrect"; x: number; y: number; w: number; h: number; r: number; fill: Rgb } | { kind: "circle"; cx: number; cy: number; r: number; fill: Rgb };

const BG: Rgb = [0x0a, 0x0b, 0x0e];
const INK: Rgb = [0xed, 0xee, 0xf2];
export const SHAPES: Shape[] = [
  { kind: "rrect", x: 0, y: 0, w: 96, h: 96, r: 22, fill: BG },
  { kind: "circle", cx: 48, cy: 25, r: 8, fill: INK },
  { kind: "rrect", x: 43.5, y: 39, w: 9, h: 12, r: 4.5, fill: INK },
  { kind: "rrect", x: 43.5, y: 57, w: 9, h: 22, r: 4.5, fill: INK },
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

/** PNG RGBA carré de `size` px (coins transparents, bords lissés). */
export function renderIcon(size: number, samples = 4): Buffer {
  const scale = 96 / size;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    const row = py * (size * 4 + 1);
    raw[row] = 0; // filtre « None »
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) * scale;
          const y = (py + (sy + 0.5) / samples) * scale;
          let fill: Rgb | null = null;
          for (const s of SHAPES) if (inside(s, x, y)) fill = s.fill;
          if (fill) {
            r += fill[0];
            g += fill[1];
            b += fill[2];
            a += 1;
          }
        }
      }
      const o = row + 1 + px * 4;
      // Couleur moyenne des échantillons couverts (non prémultipliée), alpha = couverture.
      raw[o] = a ? Math.round(r / a) : 0;
      raw[o + 1] = a ? Math.round(g / a) : 0;
      raw[o + 2] = a ? Math.round(b / a) : 0;
      raw[o + 3] = Math.round((a / (samples * samples)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const ICONS = { "logo.png": 1024, "composer-icon.png": 256 } as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "openai", "package", "assets");
  mkdirSync(out, { recursive: true });
  for (const [name, size] of Object.entries(ICONS)) {
    writeFileSync(join(out, name), renderIcon(size));
    console.log(`${name} ${size}×${size}`);
  }
}
