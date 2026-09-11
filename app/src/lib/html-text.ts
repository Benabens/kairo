/**
 * HTML → texte brut, pour les descriptions d'annonces qui arrivent en HTML
 * (Greenhouse : ~2 400 offres en base). Zéro dépendance, exécuté côté
 * serveur (`data-actions.ts`) : la fiche ne reçoit que du texte, les
 * paragraphes sont reconstitués sur les sauts de blocs.
 */

const BLOCK_END = /<\/(p|div|li|ul|ol|h[1-6]|tr|table|blockquote|section|article)\s*>/gi;
const BLOCK_BREAK = /<(br|hr)\s*\/?>/gi;
const LIST_ITEM = /<li[^>]*>/gi;
const TAG = /<[^>]+>/g;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  ecirc: "ê",
  ocirc: "ô",
  ugrave: "ù",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Vrai si le texte ressemble à du HTML (balise ouvrante ou entité). */
export function looksLikeHtml(text: string): boolean {
  return /<[a-z][^>]*>/i.test(text) || /&[a-z#0-9]+;/i.test(text);
}

/** Convertit un fragment HTML en texte : blocs → sauts de ligne, puces → « • ». */
export function htmlToText(html: string): string {
  if (!looksLikeHtml(html)) return html;
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(LIST_ITEM, "\n• ")
    .replace(BLOCK_END, "\n\n")
    .replace(BLOCK_BREAK, "\n")
    .replace(TAG, "");
  return decodeEntities(text)
    .replace(/ /g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
