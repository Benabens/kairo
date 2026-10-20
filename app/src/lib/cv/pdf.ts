/**
 * « Mon CV » adapté — le PDF d'une page (module pur, côté serveur).
 *
 * Même mise en forme pour tous les comptes, sur le modèle du CV de Ben (`Brain/CV/cv.py`,
 * reportlab) : Times, nom centré, coordonnées sur une ligne, rubriques en capitales soulignées
 * d'un filet, entrées avec l'organisation en gras et les dates (ou le lien) à droite, ligne de
 * technologies en italique, puces. Le texte reste du texte (polices standard du PDF) : un filtre
 * ATS le lit tel quel. Aucun modèle ici : la Version adaptée est mise en page, rien d'autre.
 *
 * Une page : les tailles se resserrent un peu (jusqu'à 88 %) ; au-delà, `TooLong` dit de combien
 * de lignes le CV dépasse — c'est à la personne de choisir quoi retirer.
 */
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { sectionsOf, type AdaptedLine, type Header } from "./adapt";
import { urlsIn } from "./split";

export class TooLong extends Error {
  constructor(readonly overflowLines: number) {
    super(`Le CV adapté dépasse une page d'environ ${overflowLines} ligne${overflowLines > 1 ? "s" : ""}.`);
  }
}

// --- la ligne d'une entrée -------------------------------------------------------------------

const MONTH = /\b(?:jan|feb|fév|fev|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|aoû|aou|sep|sept|oct|nov|dec|déc)[a-zé]*\.?\b/i;
const YEAR = /\b(?:19|20)\d\d\b/;
const DATEISH = (s: string): boolean => YEAR.test(s) || /\b(?:present|aujourd'hui|now|en cours|ongoing)\b/i.test(s) || (MONTH.test(s) && s.length <= 30);
const LINKISH = (s: string): boolean => urlsIn(s).length > 0 && s.split(/\s+/).length <= 2 || /^(?:github|gitlab|linkedin|website|site|demo|paper)$/i.test(s.trim());

/** La première ligne d'une entrée : la partie en gras (l'organisation), le reste, et ce qui va à droite. */
export function entryParts(text: string): { bold: string; rest: string; right: string } {
  const segments = text.split(" · ");
  const right: string[] = [];
  while (segments.length > 1) {
    const last = segments[segments.length - 1].trim();
    if (!(DATEISH(last) || LINKISH(last))) break;
    right.unshift(last);
    segments.pop();
  }
  // Un lieu court juste avant la date l'accompagne à droite (« Remote · Jun – Sep 2024 »).
  const place = segments.length > 1 ? segments[segments.length - 1].trim() : "";
  if (right.length && DATEISH(right[0]) && place && place.length <= 20 && !/[,;()]/.test(place)) {
    right.unshift(place);
    segments.pop();
  }
  const left = segments.join(" · ");
  const label = /^([^,;(—·]{2,40}:)\s/.exec(left);
  if (label) return { bold: label[1], rest: left.slice(label[1].length), right: right.join(" · ") };
  const cuts = [left.indexOf(", "), left.indexOf(" — "), left.indexOf(" ("), left.indexOf("; "), left.indexOf(" · ")].filter((i) => i > 0);
  if (cuts.length === 0) return { bold: left, rest: "", right: right.join(" · ") };
  const at = Math.min(...cuts);
  const end = left[at] === "," || left[at] === ";" ? at + 1 : at;
  return { bold: left.slice(0, end), rest: left.slice(end), right: right.join(" · ") };
}

// --- le texte que Times sait écrire ----------------------------------------------------------

const SUBSTITUTES: Record<string, string> = { "→": "->", "←": "<-", "⇒": "=>", "≈": "~", "≥": ">=", "≤": "<=", "−": "-", "\u2011": "-", "\u2010": "-", "✓": "", "✔": "", "★": "*", "\u00a0": " ", "\u202f": " ", "\u2009": " ", "\t": " " };

function writable(text: string, supported: Set<number>): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (supported.has(code)) {
      out += ch;
      continue;
    }
    if (ch in SUBSTITUTES) {
      out += SUBSTITUTES[ch];
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += [...base].every((c) => supported.has(c.codePointAt(0)!)) && base ? base : "?";
  }
  return out;
}

// --- la mise en page ---------------------------------------------------------------------------

const MM = 72 / 25.4;
const PAGE = { w: 595.28, h: 841.89 };
const X0 = 12 * MM;
const WIDTH = PAGE.w - 2 * X0;
const TOP = PAGE.h - (9 * MM + 6);
const BOTTOM = 5 * MM + 6;
const SCALES = [1, 0.97, 0.94, 0.91, 0.88];

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}
interface Run {
  text: string;
  font: PDFFont;
}
interface Style {
  size: number;
  leading: number;
}

/** Ce qu'on dessine : une liste d'opérations, mesurée avant d'être posée. */
type Op =
  | { kind: "text"; x: number; dy: number; runs: Run[]; size: number; align?: "center" | "right"; width?: number; link?: string }
  | { kind: "rule"; dy: number };

class Layout {
  ops: Op[] = [];
  height = 0;
  constructor(
    readonly f: Fonts,
    readonly k: number,
  ) {}

  style(size: number, leading: number): Style {
    return { size: size * this.k, leading: leading * this.k };
  }

  space(pt: number): void {
    this.height += pt * this.k;
  }

  /** Coupe des morceaux de texte (polices mêlées) en lignes de `width` au plus. */
  wrap(runs: Run[], size: number, width: number): Run[][] {
    const words: Run[] = [];
    for (const run of runs) for (const part of run.text.split(/(?<= )/)) if (part) words.push({ text: part, font: run.font });
    const lines: Run[][] = [[]];
    let used = 0;
    for (const w of words) {
      const wWidth = w.font.widthOfTextAtSize(w.text, size);
      const trimmed = w.font.widthOfTextAtSize(w.text.trimEnd(), size);
      if (used + trimmed > width && lines.at(-1)!.length > 0) {
        lines.push([]);
        used = 0;
        if (!w.text.trim()) continue;
      }
      lines.at(-1)!.push(w);
      used += wWidth;
    }
    return lines.map((l) => mergeRuns(l));
  }

  paragraph(runs: Run[], st: Style, x: number, width: number, opts: { align?: "center"; firstDy?: number } = {}): number {
    const lines = this.wrap(runs, st.size, width);
    lines.forEach((line, i) => {
      this.height += i === 0 && opts.firstDy !== undefined ? opts.firstDy : st.leading;
      this.ops.push({ kind: "text", x, dy: this.height, runs: line, size: st.size, align: opts.align, width });
    });
    return lines.length;
  }
}

function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && last.font === r.font) last.text += r.text;
    else out.push({ ...r });
  }
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.trimEnd();
  return out;
}

function layout(version: AdaptedLine[], header: Header, f: Fonts, k: number, clean: (s: string) => string): Layout {
  const L = new Layout(f, k);
  const name = L.style(17, 19);
  const contact = L.style(9.6, 12);
  const sec = L.style(10.8, 12.5);
  const entry = L.style(9.6, 11);
  const ital = L.style(9.4, 10.6);
  const body = L.style(9.3, 10.6);
  const indent = 21 * k;

  if (header.name.trim()) L.paragraph([{ text: clean(header.name.trim()), font: f.bold }], name, X0, WIDTH, { align: "center" });
  const contacts = header.contacts.map((c) => c.trim()).filter(Boolean);
  if (contacts.length) L.paragraph([{ text: clean(contacts.join(" · ")), font: f.regular }], contact, X0, WIDTH, { align: "center" });

  for (const section of sectionsOf(version)) {
    L.space(2.6);
    if (section.title) L.paragraph([{ text: clean(section.title.toUpperCase()), font: f.bold }], sec, X0, WIDTH);
    L.space(0.5 + 0.6 / k);
    L.ops.push({ kind: "rule", dy: L.height });
    L.space(1.8);
    for (const block of section.blocks) {
      const head = block.head;
      const [first, ...more] = head.text.split("\n");
      // Une suite de phrase (minuscule) se recolle à la ligne d'avant ; sinon c'est la ligne en italique.
      const joined = more.length && /^\p{Ll}/u.test(more[0].trim()) ? `${first} ${more.join(" ")}` : first;
      const second = more.length && !/^\p{Ll}/u.test(more[0].trim()) ? more.join(" ") : "";
      if (head.kind === "skills") {
        const parts = entryParts(joined);
        L.paragraph([{ text: clean(parts.bold), font: f.bold }, { text: clean(parts.rest + (parts.right ? ` · ${parts.right}` : "")), font: f.regular }], body, X0, WIDTH);
      } else {
        const parts = entryParts(joined);
        const right = clean(parts.right);
        const rightWidth = right ? f.regular.widthOfTextAtSize(right, entry.size) + 8 : 0;
        L.space(0.9);
        const top = L.height + entry.leading;
        L.paragraph([{ text: clean(parts.bold), font: f.bold }, { text: clean(parts.rest), font: f.regular }], entry, X0, WIDTH - rightWidth);
        if (right) {
          const link = urlsIn(right)[0];
          L.ops.push({ kind: "text", x: X0, dy: top, runs: [{ text: right, font: f.regular }], size: entry.size, align: "right", width: WIDTH, link });
        }
        if (second) L.paragraph([{ text: clean(second), font: f.italic }], ital, X0, WIDTH);
      }
      for (const bullet of block.bullets) {
        const n = L.paragraph([{ text: clean(bullet.text.replace(/\s*\n\s*/g, " ")), font: f.regular }], body, X0 + indent, WIDTH - indent);
        const op = L.ops[L.ops.length - n];
        if (op.kind === "text") L.ops.push({ kind: "text", x: X0 + 8 * k, dy: op.dy, runs: [{ text: "•", font: f.regular }], size: body.size });
      }
    }
  }
  return L;
}

function draw(page: PDFPage, doc: PDFDocument, ops: Op[]): void {
  for (const op of ops) {
    const y = TOP - op.dy;
    if (op.kind === "rule") {
      page.drawLine({ start: { x: X0, y }, end: { x: X0 + WIDTH, y }, thickness: 0.6, color: rgb(0, 0, 0) });
      continue;
    }
    const total = op.runs.reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, op.size), 0);
    let x = op.align === "center" ? op.x + ((op.width ?? WIDTH) - total) / 2 : op.align === "right" ? op.x + (op.width ?? WIDTH) - total : op.x;
    const startX = x;
    for (const r of op.runs) {
      page.drawText(r.text, { x, y, size: op.size, font: r.font, color: rgb(0, 0, 0) });
      x += r.font.widthOfTextAtSize(r.text, op.size);
    }
    if (op.link) {
      const annot = doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [startX, y - 2, startX + total, y + op.size],
          Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFString.of(op.link) },
        }),
      );
      page.node.addAnnot(annot);
    }
  }
}

/** Le PDF d'une page de la Version adaptée. `TooLong` : même resserré, il ne tient pas. */
export async function composePdf(version: AdaptedLine[], header: Header): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(header.name.trim() ? `${header.name.trim()} — CV` : "CV");
  doc.setAuthor(header.name.trim());
  doc.setProducer("Kairo");
  doc.setCreator("Kairo");
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    boldItalic: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
  };
  const supported = new Set(fonts.regular.getCharacterSet());
  const clean = (s: string) => writable(s, supported);
  const room = TOP - BOTTOM;
  let last: Layout | null = null;
  for (const k of SCALES) {
    last = layout(version, header, fonts, k, clean);
    if (last.height <= room) break;
  }
  if (!last || last.height > room) throw new TooLong(Math.ceil((last!.height - room) / (10.6 * SCALES.at(-1)!)));
  const page = doc.addPage([PAGE.w, PAGE.h]);
  draw(page, doc, last.ops);
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  return doc.save();
}
