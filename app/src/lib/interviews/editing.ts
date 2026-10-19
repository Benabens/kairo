/**
 * L'éditeur de « S'entraîner » — l'indentation, pure (quatre espaces, comme Python le veut).
 * Chaque fonction rend la modification à appliquer : remplacer [from, to) par `text`, puis
 * sélectionner [selStart, selEnd). L'éditeur l'applique par `insertText` (l'annulation marche).
 */
export interface Edit {
  from: number;
  to: number;
  text: string;
  selStart: number;
  selEnd: number;
}

export const INDENT = "    ";

/** Les lignes touchées par la sélection [start, end). */
function block(src: string, start: number, end: number): { from: number; to: number } {
  const from = src.lastIndexOf("\n", start - 1) + 1;
  // Une sélection qui finit au début d'une ligne ne la touche pas.
  const last = end > start && src[end - 1] === "\n" ? end - 1 : end;
  const nl = src.indexOf("\n", last);
  return { from, to: nl === -1 ? src.length : nl };
}

export function indent(src: string, start: number, end: number): Edit {
  if (start === end) return { from: start, to: end, text: INDENT, selStart: start + INDENT.length, selEnd: start + INDENT.length };
  const { from, to } = block(src, start, end);
  const text = src.slice(from, to).split("\n").map((l) => INDENT + l).join("\n");
  return { from, to, text, selStart: from, selEnd: from + text.length };
}

/** `null` : rien à retirer. */
export function outdent(src: string, start: number, end: number): Edit | null {
  const { from, to } = block(src, start, end);
  const before = src.slice(from, to);
  const text = before.split("\n").map((l) => l.replace(/^ {1,4}/, "")).join("\n");
  if (text === before) return null;
  return { from, to, text, selStart: from, selEnd: from + text.length };
}

export function newline(src: string, pos: number): Edit {
  const line = src.slice(src.lastIndexOf("\n", pos - 1) + 1, pos);
  const lead = /^ */.exec(line)?.[0] ?? "";
  const text = `\n${lead}${line.trimEnd().endsWith(":") ? INDENT : ""}`;
  return { from: pos, to: pos, text, selStart: pos + text.length, selEnd: pos + text.length };
}
