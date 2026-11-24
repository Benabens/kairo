/**
 * Le Markdown d'un cours, lu en blocs simples, pur. Pas de bibliothèque, et surtout pas de HTML :
 * le texte de la personne devient des éléments React (`components/courses/course-markdown.tsx`),
 * jamais `dangerouslySetInnerHTML`. Couvre ce qu'on écrit dans un cours (et dans Obsidian) :
 * titres, paragraphes, listes imbriquées, code, citations et callouts, gras, italique, code en
 * ligne, liens (https, http, obsidian seulement), wikiliens (montrés en texte), surlignage.
 */

export type Inline =
  | { type: "text" | "strong" | "em" | "code" | "mark"; text: string }
  | { type: "link"; text: string; href: string };

export interface ListItem {
  text: string;
  children: Block[];
}

export type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: ListItem[] }
  | { type: "code"; lang: string | null; text: string }
  | { type: "quote"; title: string | null; blocks: Block[] }
  | { type: "rule" };

/** Un lien qu'on peut ouvrir : https, http ou obsidian (jamais javascript:, data:, file:…). */
export function safeHref(raw: string): string | null {
  const url = raw.trim();
  return /^(https?|obsidian):\/\//i.test(url) ? url : null;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const indentOf = (s: string) => s.replace(/\t/g, "    ").length;

function parseList(lines: string[], start: number): { block: Block; next: number } {
  const first = LIST_ITEM.exec(lines[start])!;
  const base = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST_ITEM.exec(lines[i]);
    if (!m || indentOf(m[1]) < base) break;
    if (indentOf(m[1]) > base) {
      // Une sous-liste de l'élément courant.
      const sub = parseList(lines, i);
      items.at(-1)?.children.push(sub.block);
      i = sub.next;
      continue;
    }
    items.push({ text: m[3].replace(/^\[[ xX]\]\s*/, ""), children: [] });
    i++;
    // Les lignes de continuation (indentées, pas une puce) prolongent le texte de l'élément.
    while (i < lines.length && lines[i].trim() && !LIST_ITEM.test(lines[i]) && /^\s+/.test(lines[i])) {
      items[items.length - 1].text += `\n${lines[i].trim()}`;
      i++;
    }
  }
  return { block: { type: "list", ordered, items }, next: i };
}

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push({ type: "code", lang: fence[2] || null, text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      out.push({ type: "heading", level: h[1].length, text: h[2] });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) inner.push(lines[i++].replace(/^\s*>\s?/, ""));
      const callout = /^\[!(\w+)\][-+]?\s*(.*)$/.exec(inner[0] ?? "");
      out.push({
        type: "quote",
        title: callout ? callout[2] || null : null,
        blocks: parseMarkdown((callout ? inner.slice(1) : inner).join("\n")),
      });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const { block, next } = parseList(lines, i);
      out.push(block);
      i = next;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !LIST_ITEM.test(lines[i]) && !/^(#{1,6}\s|\s*>|\s*```|\s*~~~)/.test(lines[i])) {
      para.push(lines[i++].trim());
    }
    out.push({ type: "paragraph", text: para.join("\n") });
  }
  return out;
}

const INLINE =
  /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(==[^=]+==)|(\[\[[^\]]+\]\])|(\[[^\]]+\]\((?:[^()\s]|\([^()\s]*\))+\))|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const push = (node: Inline) => {
    if (node.text) out.push(node);
  };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) push({ type: "text", text: text.slice(last, m.index) });
    const t = m[0];
    if (m[1]) push({ type: "code", text: t.slice(1, -1) });
    else if (m[2]) push({ type: "strong", text: t.slice(2, -2) });
    else if (m[3]) push({ type: "mark", text: t.slice(2, -2) });
    else if (m[4]) {
      // [[Note#^bloc|Texte]] → « Texte », sinon le nom de la note (un lien Obsidian n'a pas d'adresse ici).
      const inner = t.slice(2, -2);
      const alias = inner.split("|")[1];
      push({ type: "text", text: (alias ?? inner.split("#")[0]).trim() });
    } else if (m[5]) {
      const lm = /^\[([^\]]+)\]\((.+)\)$/.exec(t)!;
      const href = safeHref(lm[2]);
      push(href ? { type: "link", text: lm[1], href } : { type: "text", text: lm[1] });
    } else if (m[6]) push({ type: "em", text: t.slice(1, -1) });
    last = m.index! + t.length;
  }
  if (last < text.length) push({ type: "text", text: text.slice(last) });
  return out;
}
