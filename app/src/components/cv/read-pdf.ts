/**
 * Lire le CV (PDF) dans le navigateur : ses lignes visuelles, avec leur retrait et leur
 * hauteur, pour le découpage par règles (lib/cv/split.ts). Le fichier ne passe jamais par le
 * serveur de l'app ; pdf.js (via unpdf) n'est chargé qu'au moment de lire.
 */
import type { VisualLine } from "@/lib/cv/split";

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export class UnreadablePdf extends Error {}

/** Les morceaux de texte d'une même hauteur forment une ligne ; un grand blanc entre deux devient « · ». */
function linesOfPage(items: TextItem[], pageHeight: number, offset: number): VisualLine[] {
  const pieces = items
    .filter((it) => it.str.trim())
    .map((it) => ({ text: it.str, x: it.transform[4], y: offset + pageHeight - it.transform[5], w: it.width, size: Math.abs(it.transform[3]) || it.height || 10 }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: (typeof pieces)[] = [];
  for (const p of pieces) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].y - p.y) <= Math.max(2, p.size * 0.45)) row.push(p);
    else rows.push([p]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let text = "";
    let end = row[0].x;
    for (const p of row) {
      const gap = p.x - end;
      if (text) text += gap > p.size * 2.5 ? " · " : gap > p.size * 0.15 && !text.endsWith(" ") && !p.text.startsWith(" ") ? " " : "";
      text += p.text;
      end = p.x + p.w;
    }
    return { text: text.replace(/\s+/g, " ").trim(), x: Math.round(row[0].x), y: Math.round(row[0].y) };
  });
}

export async function readPdf(data: ArrayBuffer): Promise<VisualLine[]> {
  const { getDocumentProxy } = await import("unpdf");
  // Lire le texte, rien d'autre : aucune police n'est posée dans la page.
  const pdf = await getDocumentProxy(new Uint8Array(data), { disableFontFace: true });
  const out: VisualLine[] = [];
  let offset = 0;
  for (let n = 1; n <= Math.min(pdf.numPages, 6); n += 1) {
    const page = await pdf.getPage(n);
    const { height } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    out.push(...linesOfPage(content.items.filter((i) => "str" in i && "transform" in i) as TextItem[], height, offset));
    offset += height;
  }
  if (out.length < 3) throw new UnreadablePdf("Ce PDF ne contient pas de texte lisible, c'est peut-être un scan. Colle le texte de ton CV à la place.");
  return out;
}
