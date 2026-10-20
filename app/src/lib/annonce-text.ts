/**
 * Texte d'une annonce → blocs à afficher dans la fiche (module pur, sans DOM).
 *
 * La base garde le texte tel que la source l'a donné : Markdown pour les reprises Indeed
 * (JobSpy, échappements « \- » compris), HTML pour les pages carrières (Greenhouse…), texte
 * brut ailleurs. La fiche ne rend que ces blocs, en éléments React : aucun HTML de l'annonce
 * n'est inséré ni exécuté, un lien n'est gardé que vers le web (http, https) ou un e-mail.
 * Le texte de l'employeur n'est jamais réécrit (une coquille reste une coquille).
 */

export interface Inline {
  /** Texte affiché ; un saut de ligne voulu par l'annonce y reste (« \n »). */
  text: string;
  strong?: true;
  em?: true;
  /** Lien web vérifié (http, https, mailto). */
  href?: string;
}

export type Block =
  | { kind: "heading"; inlines: Inline[] }
  | { kind: "paragraph"; inlines: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] };

type Style = Omit<Inline, "text">;

/* ---------------- Liens ---------------- */

/** L'adresse si c'est un lien web ou un e-mail, sinon null (javascript:, data:, relatif…). */
function safeHref(url: string): string | null {
  const href = url.trim();
  try {
    const { protocol } = new URL(href);
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:" ? href : null;
  } catch {
    return null;
  }
}

/* ---------------- En ligne ---------------- */

/** Ponctuation que Markdown permet d'échapper (« \- », « \* »…). */
const ESCAPABLE = "\\`*_{}[]()#+-.!|&<>~=:\"'";
/**
 * Un caractère échappé est mis de côté le temps de lire la ligne : il devient un caractère
 * privé (U+E000 + son code), que les motifs ci-dessous ne voient pas, puis il est rendu.
 */
const PRIVATE = 0xe000;
const PRIVATE_RANGE = /[\ue000-\ue07f]/g;

function protect(text: string): string {
  return text
    .replace(PRIVATE_RANGE, "")
    .replace(/\\(.)/g, (match, c: string) => (ESCAPABLE.includes(c) ? String.fromCharCode(PRIVATE + c.charCodeAt(0)) : match));
}

function restore(text: string): string {
  return text.replace(PRIVATE_RANGE, (c) => String.fromCharCode(c.charCodeAt(0) - PRIVATE));
}

function push(out: Inline[], text: string, style: Style): void {
  if (text === "") return;
  const last = out[out.length - 1];
  if (last && last.strong === style.strong && last.em === style.em && last.href === style.href) {
    last.text += text;
    return;
  }
  const inline: Inline = { text };
  if (style.strong) inline.strong = true;
  if (style.em) inline.em = true;
  if (style.href) inline.href = style.href;
  out.push(inline);
}

interface Rule {
  re: RegExp;
  /** Pas de lien dans un lien. */
  link?: true;
  apply: (m: RegExpExecArray, style: Style, out: Inline[]) => void;
}

const RULES: Rule[] = [
  {
    // [texte](adresse) — une paire de parenthèses permise dans l'adresse.
    re: /\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"\n]*")?\)/,
    link: true,
    apply: (m, style, out) => {
      const href = safeHref(decodeEntities(restore(m[2])));
      inline(m[1], href ? { ...style, href } : style, out);
    },
  },
  {
    re: /<((?:https?:\/\/|mailto:)[^>\s]+)>/,
    link: true,
    apply: (m, style, out) => {
      const url = decodeEntities(restore(m[1]));
      const href = safeHref(url);
      push(out, url, href ? { ...style, href } : style);
    },
  },
  {
    re: /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|__(?=\S)([\s\S]+?)(?<=\S)__/,
    apply: (m, style, out) => inline(m[1] ?? m[2], { ...style, strong: true }, out),
  },
  {
    re: /(?<![*\w])\*(?=[^\s*])([\s\S]+?)(?<=[^\s*])\*(?![*\w])|(?<!\w)_(?=[^\s_])([\s\S]+?)(?<=[^\s_])_(?!\w)/,
    apply: (m, style, out) => inline(m[1] ?? m[2], { ...style, em: true }, out),
  },
  {
    // Adresse nue : la ponctuation qui la suit n'en fait pas partie.
    re: /\bhttps?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/,
    link: true,
    apply: (m, style, out) => {
      const url = decodeEntities(restore(m[0]));
      const href = safeHref(url);
      push(out, url, href ? { ...style, href } : style);
    },
  },
];

/**
 * Le texte entre deux marques : un « ** » resté seul (conversion ratée en amont, l'employeur
 * n'écrit pas d'astérisques nus : JobSpy les échappe) tombe ; une entité restée encodée
 * (« AI &amp; Data ») est décodée.
 */
function plainText(segment: string): string {
  return decodeEntities(restore(segment.replace(/\*{2,}/g, "")));
}

/** Lit le gras, l'italique et les liens d'un texte déjà protégé (`protect`). */
function inline(text: string, style: Style, out: Inline[]): void {
  let rest = text;
  while (rest !== "") {
    let best: { rule: Rule; m: RegExpExecArray } | null = null;
    for (const rule of RULES) {
      if (rule.link && style.href) continue;
      const m = rule.re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { rule, m };
    }
    if (!best) {
      push(out, plainText(rest), style);
      return;
    }
    push(out, plainText(rest.slice(0, best.m.index)), style);
    best.rule.apply(best.m, style, out);
    rest = rest.slice(best.m.index + best.m[0].length);
  }
}

function markdownInlines(text: string): Inline[] {
  const out: Inline[] = [];
  inline(protect(text), {}, out);
  return out;
}

/* ---------------- Blocs ---------------- */

const BULLET = /^\s*[*+\-•–]\s+(.*)$/;
const ORDERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const RULE_LINE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
/** Soulignement d'un titre (« Title⏎=====» ou « -----») ; sans titre au-dessus, un simple filet. */
const SETEXT = /^\s*(?:={3,}|-{3,})\s*$/;
const ATX_HEADING = /^\s*#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
/** Une ligne entièrement en gras : un intertitre de l'annonce. */
const BOLD_LINE = /^\s*\*\*((?:(?!\*\*).)+)\*\*\s*$/;

/** Un intertitre ne garde pas son gras : c'est le style du titre qui le porte. */
function plainHeading(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const piece of inlines) push(out, piece.text, { em: piece.em, href: piece.href });
  return out;
}

/**
 * Défauts de la conversion de JobSpy, réparés avant la lecture : un intertitre en gras collé
 * au texte qui le suit (« **About the program**Our… »), la première puce collée à
 * l'intertitre qui la précède (« **Submitting Your Application*** Each… »), et le gras tapé
 * en Markdown par l'employeur dans un champ texte, que JobSpy a échappé (« \*\*Lead\*\* »).
 */
function repairJobSpy(text: string): string {
  return text
    .replace(/\\\*\\\*(?=\S)([^\n]+?)(?<=\S)\\\*\\\*/g, "**$1**")
    .replace(/(?<!\*)\*\*([^*\n]+?)\*\*\*[ \t]+/g, "**$1**\n* ")
    .replace(/^([ \t]*)\*\*([^*\n]{1,100}?)\*\*(?=[A-ZÀ-Ý0-9])/gm, "$1**$2**\n");
}

function markdownBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = (): void => {
    if (paragraph.length) blocks.push({ kind: "paragraph", inlines: markdownInlines(paragraph.join("\n")) });
    paragraph = [];
  };
  const flushList = (): void => {
    if (list) blocks.push({ kind: "list", ordered: list.ordered, items: list.items.map(markdownInlines) });
    list = null;
  };
  const heading = (text: string): void => {
    flushParagraph();
    flushList();
    const inlines = plainHeading(markdownInlines(text));
    if (inlines.length) blocks.push({ kind: "heading", inlines });
  };

  for (const line of repairJobSpy(raw).split("\n")) {
    if (SETEXT.test(line) && paragraph.length) {
      const title = paragraph.pop()!;
      heading(title);
      continue;
    }
    if (line.trim() === "" || RULE_LINE.test(line) || SETEXT.test(line)) {
      flushParagraph();
      flushList();
      continue;
    }
    const atx = ATX_HEADING.exec(line);
    if (atx) {
      heading(atx[1]);
      continue;
    }
    const bold = BOLD_LINE.exec(line);
    if (bold && bold[1].trim().length <= 100) {
      heading(`**${bold[1]}**`);
      continue;
    }
    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    const item = bullet ?? ordered;
    if (item) {
      flushParagraph();
      const isOrdered = !!ordered;
      if (list && list.ordered !== isOrdered) flushList();
      list ??= { ordered: isOrdered, items: [] };
      list.items.push(item[1].trim());
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  return blocks;
}


/* ---------------- HTML ---------------- */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»",
  ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", times: "×",
  euro: "€", pound: "£", copy: "©", reg: "®", trade: "™",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", auml: "ä",
  ccedil: "ç", icirc: "î", iuml: "ï", ocirc: "ô", ouml: "ö", ugrave: "ù", ucirc: "û", uuml: "ü",
  Eacute: "É", Agrave: "À", Ccedil: "Ç", szlig: "ß", ntilde: "ñ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? match;
  });
}

const HTML_TAG = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/i;
const ESCAPED_TAG = /&lt;\/?[a-z][a-z0-9]*(?:\s[\s\S]*?)?\/?&gt;/i;
/** Éléments dont le contenu n'est jamais du texte de l'annonce. */
const DROPPED = /<(script|style|noscript|template|svg|iframe|object|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const TOKEN = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|(<)/g;
const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "header", "footer", "main", "aside", "blockquote", "pre", "address", "center",
  "table", "thead", "tbody", "tfoot", "tr", "dl", "dt", "dd", "figure", "figcaption", "form", "fieldset", "details", "summary", "hr",
]);
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/** Espaces de bord retirés, espaces autour d'un saut de ligne aussi ; les pièces vides tombent. */
function tidy(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const piece of inlines) push(out, piece.text.replace(/ *\n */g, "\n"), piece);
  if (out.length) {
    out[0].text = out[0].text.replace(/^[ \n]+/, "");
    const last = out[out.length - 1];
    last.text = last.text.replace(/[ \n]+$/, "");
  }
  return out.filter((piece) => piece.text !== "");
}

function htmlBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const lists: { ordered: boolean; items: Inline[][] }[] = [];
  let current: Inline[] = [];
  let heading = false;
  let strong = 0;
  let em = 0;
  const hrefs: (string | null)[] = [];

  const style = (): Style => {
    const s: Style = {};
    if (strong > 0) s.strong = true;
    if (em > 0) s.em = true;
    const href = hrefs.length ? hrefs[hrefs.length - 1] : null;
    if (href) s.href = href;
    return s;
  };
  const flush = (): void => {
    const inlines = tidy(current);
    current = [];
    if (!inlines.length) return;
    if (heading) blocks.push({ kind: "heading", inlines: plainHeading(inlines) });
    else if (lists.length) lists[lists.length - 1].items.push(inlines);
    else blocks.push({ kind: "paragraph", inlines });
  };

  const source = html.replace(/<!--[\s\S]*?-->/g, "").replace(DROPPED, " ");
  for (const m of source.matchAll(TOKEN)) {
    const [, closing, rawTag, attrs, text, stray] = m;
    if (text !== undefined || stray !== undefined) {
      // Le Markdown tapé dans l'éditeur de l'employeur (« **gras** ») et les adresses nues sont lus aussi.
      const piece = (text ?? stray).replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/\s+/g, " ").replace(PRIVATE_RANGE, "");
      inline(piece, style(), current);
      continue;
    }
    const tag = rawTag.toLowerCase();
    const close = closing === "/";
    if (/^h[1-6]$/.test(tag)) {
      flush();
      heading = !close;
    } else if (tag === "ul" || tag === "ol") {
      flush();
      if (!close) lists.push({ ordered: tag === "ol", items: [] });
      else {
        const list = lists.pop();
        if (list?.items.length) {
          if (lists.length) lists[lists.length - 1].items.push(...list.items);
          else blocks.push({ kind: "list", ordered: list.ordered, items: list.items });
        }
      }
    } else if (tag === "li" || BLOCK_TAGS.has(tag)) {
      flush();
    } else if (tag === "br") {
      push(current, "\n", style());
    } else if (tag === "td" || tag === "th") {
      if (close) push(current, " ", style());
    } else if (tag === "strong" || tag === "b") {
      strong = Math.max(0, strong + (close ? -1 : 1));
    } else if (tag === "em" || tag === "i") {
      em = Math.max(0, em + (close ? -1 : 1));
    } else if (tag === "a") {
      if (close) hrefs.pop();
      else {
        const h = HREF.exec(attrs);
        hrefs.push(h ? safeHref(decodeEntities(h[1] ?? h[2] ?? h[3] ?? "")) : null);
      }
    }
  }
  flush();
  // Une liste jamais fermée par l'annonce reste lue.
  while (lists.length) {
    const list = lists.shift()!;
    if (list.items.length) blocks.push({ kind: "list", ordered: list.ordered, items: list.items });
  }
  return blocks;
}

/* ---------------- Entrée ---------------- */

/** Un paragraphe court, tout en gras, sans lien ni saut de ligne : l'intertitre de l'annonce. */
function promoteHeadings(blocks: Block[]): Block[] {
  return blocks.map((b) => {
    if (b.kind !== "paragraph") return b;
    const text = b.inlines.map((i) => i.text).join("");
    const allStrong = b.inlines.every((i) => i.strong || i.text.trim() === "");
    if (!allStrong || text.length > 100 || text.includes("\n") || b.inlines.some((i) => i.href)) return b;
    return { kind: "heading", inlines: plainHeading(b.inlines) };
  });
}

/** Blocs du texte de l'annonce ; liste vide quand il n'y a rien à lire. */
export function annonceBlocks(raw: string | null | undefined): Block[] {
  let text = (raw ?? "").replace(/\r\n?/g, "\n").replace(/ /g, " ");
  if (text.trim() === "") return [];
  // Du HTML échappé une fois (« &lt;p&gt; ») : décodé, puis lu comme du HTML.
  if (!HTML_TAG.test(text) && ESCAPED_TAG.test(text)) text = decodeEntities(text);
  return promoteHeadings(HTML_TAG.test(text) ? htmlBlocks(text) : markdownBlocks(text));
}

/**
 * Le texte de l'annonce sans balise, entité ni marque : intertitres et paragraphes séparés par
 * une ligne vide, puces « • ». Pour ce qui LIT l'annonce (Mon CV : mots-clés, famille de poste),
 * jamais pour l'afficher.
 */
export function annonceText(raw: string | null | undefined): string {
  const line = (inlines: Inline[]): string => inlines.map((i) => i.text).join("");
  return annonceBlocks(raw)
    .map((b) => (b.kind === "list" ? b.items.map((item) => `• ${line(item)}`).join("\n") : line(b.inlines)))
    .join("\n\n");
}
