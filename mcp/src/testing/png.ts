/**
 * Lecture minimale d'un PNG ou d'un ICO à PNG embarqués, pour les tests des icônes : taille et couleur
 * des quatre coins. Seuls les PNG 8 bits RGB / RGBA non entrelacés sont lus (ceux de `scripts/icons.mts`),
 * filtres PNG compris ; tout autre format est refusé, jamais deviné.
 */
import { inflateSync } from "node:zlib";

export type Rgba = [number, number, number, number];

export interface PngInfo {
  width: number;
  height: number;
  /** Haut-gauche, haut-droite, bas-gauche, bas-droite. */
  corners: Rgba[];
}

const SIGNATURE = "89504e470d0a1a0a";

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function readPng(buf: Buffer): PngInfo {
  if (buf.subarray(0, 8).toString("hex") !== SIGNATURE) throw new Error("pas un PNG");
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString("ascii");
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, color, , , interlace] = data.subarray(8, 13);
      if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6))
        throw new Error(`PNG non lu : profondeur ${depth}, couleur ${color}`);
      channels = color === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows: Buffer[] = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      const add = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      if (add === undefined) throw new Error(`filtre PNG ${filter}`);
      line[i] = (line[i] + add) & 0xff;
    }
    rows.push(line);
    prev = line;
  }
  const px = (x: number, y: number): Rgba => {
    const o = x * channels;
    const r = rows[y];
    return [r[o], r[o + 1], r[o + 2], channels === 4 ? r[o + 3] : 255];
  };
  return { width, height, corners: [px(0, 0), px(width - 1, 0), px(0, height - 1), px(width - 1, height - 1)] };
}

/** Images d'un ICO (entrées PNG seulement). */
export function readIco(buf: Buffer): PngInfo[] {
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) throw new Error("pas un ICO");
  return Array.from({ length: buf.readUInt16LE(4) }, (_, i) => {
    const e = 6 + 16 * i;
    const size = buf.readUInt32LE(e + 8);
    const offset = buf.readUInt32LE(e + 12);
    return readPng(buf.subarray(offset, offset + size));
  });
}

/** Coin opaque et sombre (fond Kairo #0a0b0e, tolérance large) : ni blanc, ni transparent. */
export function darkOpaque([r, g, b, a]: Rgba): boolean {
  return a === 255 && r < 40 && g < 40 && b < 40;
}
