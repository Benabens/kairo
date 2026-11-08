/**
 * « Mon CV » — la Fiche d'une Ligne, rangée par la Discussion (module pur, refonte du 02/11/2026,
 * migration 198, glossaire : CONTEXT.md › Fiche, Discussion, Matériau, Source).
 *
 * Trois origines, montrées ensemble, dans cet ordre :
 *   1. ce que la personne a écrit elle-même (`cv_line.sheet` : ses éléments, et son ancienne
 *      fiche — histoire, chiffres, liens, questions, pièges — relue dans les rubriques : rien ne
 *      se perd) ; jamais remplacé ;
 *   2. ce que Kairo a rangé à partir des Sources (`cv_line_chat.fiche`, écrit par le worker) ;
 *      la personne n'a rien à « garder » : elle modifie (l'élément devient le sien) ou retire (il
 *      ne revient plus) ;
 *   3. un lien écrit dans le CV.
 *
 * Honnêteté, vérifiée ici à chaque affichage : un fait rangé par Kairo cite ses Sources, et chaque
 * citation doit y être encore (un message retiré, une ligne changée → « à confirmer ») ; un nombre
 * qu'aucune Source ne donne est « à confirmer » et nommé. Une question de Kairo n'est jamais une
 * Source. Le worker a déjà écarté le reste (scraper/cv_chat.py).
 */
import { addedNumbers } from "./numbers";
import { foldText, newItemId, personText, quoteIn, STORY_PARTS, type CvLine, type Sheet, type SourceRef } from "./sheet";
import { urlsIn, type LineKind } from "./split";

export const FICHE_PARTS = ["context", "did", "results", "stack", "links", "questions", "pitfalls"] as const;
export type FichePart = (typeof FICHE_PARTS)[number];
export const PART_LABEL: Record<FichePart, string> = {
  context: "Contexte",
  did: "Ce que j'ai fait",
  results: "Résultats",
  stack: "Stack",
  links: "Liens",
  questions: "Questions probables",
  pitfalls: "Pièges",
};
/** Les rubriques qui énoncent un fait sur la personne : sans Source vérifiée, « à confirmer ». */
const FACT_PARTS = new Set<FichePart>(["context", "did", "results", "stack", "links"]);

/** Un élément rangé par Kairo (colonne `cv_line_chat.fiche`, le worker seul l'écrit). */
export interface FicheItem {
  key: string;
  part: FichePart;
  text: string;
  answer?: string;
  url?: string;
  say?: string;
  why?: string;
  sources: SourceRef[];
}

/** Un élément écrit par la personne (dans `cv_line.sheet.items`). `replaces` : l'élément de Kairo qu'elle a repris. */
export interface PersonItem {
  id: string;
  part: FichePart;
  text: string;
  answer?: string;
  url?: string;
  say?: string;
  why?: string;
  replaces?: string;
}

export interface ChatMessage {
  id: string;
  author: "person" | "kairo" | "claude";
  via: "keyboard" | "voice" | "mcp" | null;
  kind: "text" | "notes" | "repo" | "document" | "conversation" | null;
  title: string | null;
  body: string;
  createdAt: string;
}

export const MATERIAL_LABEL: Record<NonNullable<ChatMessage["kind"]>, string> = {
  text: "Texte",
  notes: "Notes",
  repo: "Dépôt de code",
  document: "Document",
  conversation: "Conversation",
};

/** Une Source montrée : d'où vient le fait, en mots (jamais un identifiant), et le passage cité. */
export interface ShownSource {
  label: string;
  quote: string;
  messageId: string | null;
}

export interface ShownItem {
  key: string;
  part: FichePart;
  /** you : écrit par la personne (ou repris de son ancienne fiche) ; kairo : rangé par Kairo ; cv : lien lu dans le CV. */
  by: "you" | "kairo" | "cv";
  text: string;
  answer?: string;
  url?: string;
  say?: string;
  why?: string;
  sources: ShownSource[];
  toConfirm: boolean;
  /** Les nombres qu'aucune Source ne donne. */
  missing: string[];
  /** L'élément de la personne (pour le modifier ou le retirer). */
  personId?: string;
}

export interface FicheView {
  parts: Record<FichePart, ShownItem[]>;
  /** Combien d'éléments en tout, et combien à confirmer. */
  count: number;
  toConfirm: number;
}

// --- lecture bornée ------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const isPart = (v: unknown): v is FichePart => typeof v === "string" && (FICHE_PARTS as readonly string[]).includes(v);
export const ITEM_LIMITS = { items: 60, text: 600, answer: 2000, url: 500, ref: 80, quote: 300 } as const;

function optional(o: Record<string, unknown>, out: Record<string, unknown>, keys: ("answer" | "url" | "say" | "why")[]) {
  for (const k of keys) if (typeof o[k] === "string") out[k] = str(o[k], k === "answer" ? ITEM_LIMITS.answer : ITEM_LIMITS.text);
}

export function parseChatFiche(raw: unknown): FicheItem[] {
  const items = isObj(raw) && Array.isArray(raw.items) ? raw.items : [];
  return items
    .slice(0, ITEM_LIMITS.items)
    .filter(isObj)
    .filter((o) => isPart(o.part) && typeof o.text === "string" && o.text.trim() && typeof o.key === "string")
    .map((o) => {
      const out: Record<string, unknown> = {
        key: str(o.key, 80),
        part: o.part,
        text: str(o.text, ITEM_LIMITS.text),
        sources: (Array.isArray(o.sources) ? o.sources : [])
          .filter(isObj)
          .map((s) => ({ ref: str(s.ref, ITEM_LIMITS.ref), quote: str(s.quote, ITEM_LIMITS.quote) }))
          .filter((s) => s.ref && s.quote.trim()),
      };
      optional(o, out, ["answer", "url", "say", "why"]);
      return out as unknown as FicheItem;
    });
}

export function parsePersonItems(raw: unknown): PersonItem[] {
  return (Array.isArray(raw) ? raw : [])
    .slice(0, ITEM_LIMITS.items)
    .filter(isObj)
    .filter((o) => isPart(o.part) && typeof o.id === "string" && o.id && typeof o.text === "string" && o.text.trim())
    .map((o) => {
      const out: Record<string, unknown> = { id: str(o.id, 60), part: o.part, text: str(o.text, ITEM_LIMITS.text) };
      optional(o, out, ["answer", "url", "say", "why"]);
      if (typeof o.replaces === "string") out.replaces = str(o.replaces, 120);
      return out as unknown as PersonItem;
    });
}

export function parseMessages(raw: unknown): ChatMessage[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(isObj)
    .filter((m) => typeof m.id === "string" && ["person", "kairo", "claude"].includes(String(m.author)) && typeof m.body === "string")
    .map((m) => ({
      id: m.id as string,
      author: m.author as ChatMessage["author"],
      via: ["keyboard", "voice", "mcp"].includes(String(m.via)) ? (m.via as ChatMessage["via"]) : null,
      kind: m.kind && String(m.kind) in MATERIAL_LABEL ? (m.kind as ChatMessage["kind"]) : null,
      title: typeof m.title === "string" ? m.title : null,
      body: m.body as string,
      createdAt: String(m.created_at ?? m.createdAt ?? ""),
    }));
}

// --- les Sources ---------------------------------------------------------------------------------

/** Ce que la Discussion compte comme Sources avant tout message : l'ancienne fiche de la personne. */
export function sourcesOfThread(line: CvLine): { label: string; text: string }[] {
  const legacy = personText(line.sheet);
  return legacy ? [{ label: "Tes notes (ancienne fiche)", text: legacy }] : [];
}

interface Corpus {
  texts: Map<string, string>;
  labels: Map<string, { label: string; messageId: string | null }>;
}

function corpusOf(line: CvLine, lines: CvLine[], messages: ChatMessage[]): Corpus {
  const texts = new Map<string, string>();
  const labels = new Map<string, { label: string; messageId: string | null }>();
  for (const l of lines) {
    texts.set(`line:${l.id}`, l.text);
    labels.set(`line:${l.id}`, { label: l.id === line.id ? "Ta ligne du CV" : "Ton CV", messageId: null });
  }
  const legacy = personText(line.sheet);
  if (legacy) {
    texts.set(`notes:${line.id}`, legacy);
    labels.set(`notes:${line.id}`, { label: "Tes notes (ancienne fiche)", messageId: null });
  }
  for (const m of messages) {
    // Une question de Kairo n'est jamais une Source.
    if (m.author === "kairo") continue;
    texts.set(`msg:${m.id}`, m.body);
    labels.set(`msg:${m.id}`, { label: m.author === "claude" ? `Ajouté depuis Claude${m.title ? ` : ${m.title}` : ""}` : "Toi, dans la discussion", messageId: m.id });
  }
  for (const it of parsePersonItems(line.sheet.items)) {
    texts.set(`item:${it.id}`, [it.text, it.answer, it.say, it.why].filter(Boolean).join(" — "));
    labels.set(`item:${it.id}`, { label: "Ta fiche", messageId: null });
  }
  labels.set("profile", { label: "Ton profil candidat", messageId: null });
  return { texts, labels };
}

function checked(sources: SourceRef[], corpus: Corpus): { shown: ShownSource[]; texts: string[] } {
  const shown: ShownSource[] = [];
  const texts: string[] = [];
  for (const s of sources) {
    const label = corpus.labels.get(s.ref);
    if (!label) continue;
    // Le profil n'est lu que par le worker (il y a vérifié la citation) : seul le passage cité compte.
    const text = s.ref === "profile" ? s.quote : corpus.texts.get(s.ref);
    if (text === undefined || !quoteIn(text, s.quote)) continue;
    shown.push({ label: label.label, quote: s.quote, messageId: label.messageId });
    texts.push(text);
  }
  return { shown, texts };
}

// --- la vue --------------------------------------------------------------------------------------

const emptyParts = (): Record<FichePart, ShownItem[]> => Object.fromEntries(FICHE_PARTS.map((p) => [p, []])) as unknown as Record<FichePart, ShownItem[]>;
const same = (a: string, b: string) => foldText(a) === foldText(b);

/** L'ancienne fiche (165), relue dans les rubriques : c'est la parole de la personne. */
function legacyItems(sheet: Sheet): (Omit<ShownItem, "sources" | "toConfirm" | "missing" | "by"> & { key: string })[] {
  const out: (Omit<ShownItem, "sources" | "toConfirm" | "missing" | "by"> & { key: string })[] = [];
  const storyPart: Record<(typeof STORY_PARTS)[number], FichePart> = { situation: "context", goal: "context", action: "did", result: "results" };
  for (const p of STORY_PARTS) {
    const text = sheet.story[p]?.trim();
    if (text) out.push({ key: `legacy:story:${p}`, part: storyPart[p], text });
  }
  for (const f of sheet.figures) {
    out.push({ key: `legacy:fig:${f.id}`, part: "results", text: `${f.value}${f.what ? ` — ${f.what}` : ""}${f.defend.trim() ? ` (${f.defend.trim()})` : ""}` });
  }
  for (const l of sheet.links) out.push({ key: `legacy:link:${l.id}`, part: "links", text: l.label || l.url, url: l.url });
  for (const q of sheet.questions) out.push({ key: `legacy:q:${q.id}`, part: "questions", text: q.question, answer: q.answer });
  for (const p of sheet.pitfalls) out.push({ key: `legacy:pit:${p.id}`, part: "pitfalls", text: p.avoid, say: p.say, why: p.why });
  for (const d of sheet.dontClaim) out.push({ key: `legacy:no:${d.id}`, part: "pitfalls", text: `Ne pas affirmer : ${d.text}`, why: d.why });
  return out;
}

export interface FicheInput {
  line: CvLine;
  lines: CvLine[];
  /** Ce que Kairo a rangé (null : la Discussion n'a pas encore eu lieu). */
  fiche: FicheItem[] | null;
  messages: ChatMessage[];
}

export function ficheView({ line, lines, fiche, messages }: FicheInput): FicheView {
  const parts = emptyParts();
  const sheet = line.sheet;
  const seen = new Set(sheet.seen);
  const mine = parsePersonItems(sheet.items);
  const corpus = corpusOf(line, lines, messages);
  const parent = line.parentId ? lines.find((l) => l.id === line.parentId) : undefined;
  const context = [line.text, ...(parent ? [parent.text] : []), ...lines.filter((l) => l.parentId === (parent?.id ?? line.id)).map((l) => l.text)];

  // 1. La personne : ses éléments, puis son ancienne fiche (sauf ce qu'elle a retiré ou repris).
  for (const it of mine) {
    parts[it.part].push({ ...it, key: `item:${it.id}`, by: "you", sources: [], toConfirm: false, missing: [], personId: it.id });
  }
  const replaced = new Set(mine.flatMap((m) => (m.replaces ? [m.replaces] : [])));
  for (const it of legacyItems(sheet)) {
    if (seen.has(it.key) || replaced.has(it.key)) continue;
    parts[it.part].push({ ...it, by: "you", sources: [], toConfirm: false, missing: [] });
  }

  // 2. Kairo : ce qui n'est ni retiré, ni repris, ni déjà dit par la personne.
  for (const it of fiche ?? []) {
    if (seen.has(it.key) || replaced.has(it.key)) continue;
    if (parts[it.part].some((x) => same(x.text, it.text))) continue;
    const { shown, texts } = checked(it.sources, corpus);
    const claim = it.part === "questions" ? `${it.answer ?? ""}` : it.part === "pitfalls" ? `${it.text} ${it.say ?? ""} ${it.why ?? ""}` : `${it.text}${it.url ? ` ${it.url}` : ""}`;
    const missing = addedNumbers(claim, ...context, ...texts);
    const needsSource = FACT_PARTS.has(it.part) || (it.part === "questions" && Boolean(it.answer?.trim()));
    parts[it.part].push({
      key: it.key,
      part: it.part,
      by: "kairo",
      text: it.text,
      ...(it.answer !== undefined ? { answer: it.answer } : {}),
      ...(it.url ? { url: it.url } : {}),
      ...(it.say !== undefined ? { say: it.say } : {}),
      ...(it.why !== undefined ? { why: it.why } : {}),
      sources: shown,
      toConfirm: (needsSource && shown.length === 0) || missing.length > 0,
      missing,
    });
  }

  // 3. Un lien écrit dans la ligne (ou ses puces) et pas encore dans la fiche.
  const children = lines.filter((l) => l.parentId === line.id);
  for (const url of urlsIn([line.text, ...children.map((c) => c.text)].join("\n"))) {
    const key = `cv:${url.toLowerCase()}`;
    if (seen.has(key) || parts.links.some((l) => l.url && l.url.replace(/\/$/, "").toLowerCase() === url.replace(/\/$/, "").toLowerCase())) continue;
    parts.links.push({ key, part: "links", by: "cv", text: url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), url, sources: [], toConfirm: false, missing: [] });
  }

  const all = FICHE_PARTS.flatMap((p) => parts[p]);
  return { parts, count: all.length, toConfirm: all.filter((x) => x.toConfirm).length };
}

// --- les gestes de la personne (purs : ils rendent une nouvelle Fiche) -----------------------------

const markSeen = (sheet: Sheet, key: string): string[] => [...sheet.seen.filter((k) => k !== key), key].slice(-500);
type Fields = Partial<Pick<PersonItem, "text" | "answer" | "url" | "say" | "why">>;

function clean(fields: Fields): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields) as [keyof Fields, string | undefined][]) {
    if (typeof v === "string") out[k] = v.slice(0, k === "answer" ? ITEM_LIMITS.answer : ITEM_LIMITS.text);
  }
  return out;
}

export function addPersonItem(sheet: Sheet, item: Fields & { part: FichePart; text: string }, id: () => string = newItemId): Sheet {
  const next: PersonItem = { id: id(), part: item.part, ...clean(item), text: item.text.slice(0, ITEM_LIMITS.text) };
  return { ...sheet, items: [...parsePersonItems(sheet.items), next].slice(-ITEM_LIMITS.items) };
}

/** Modifier un élément : le sien change ; celui de Kairo, de l'ancienne fiche ou du CV devient le sien. */
export function editShown(sheet: Sheet, shown: ShownItem, fields: Fields, id: () => string = newItemId): Sheet {
  const items = parsePersonItems(sheet.items);
  if (shown.personId) {
    return { ...sheet, items: items.map((it) => (it.id === shown.personId ? { ...it, ...clean(fields) } : it)) };
  }
  const next: PersonItem = {
    id: id(),
    part: shown.part,
    text: shown.text,
    ...(shown.answer !== undefined ? { answer: shown.answer } : {}),
    ...(shown.url ? { url: shown.url } : {}),
    ...(shown.say !== undefined ? { say: shown.say } : {}),
    ...(shown.why !== undefined ? { why: shown.why } : {}),
    ...clean(fields),
    replaces: shown.key,
  };
  return { ...sheet, items: [...items, next].slice(-ITEM_LIMITS.items), seen: markSeen(sheet, shown.key) };
}

/** Retirer un élément : le sien est effacé ; un autre ne revient plus. */
export function removeShown(sheet: Sheet, shown: ShownItem): Sheet {
  if (shown.personId) return { ...sheet, items: parsePersonItems(sheet.items).filter((it) => it.id !== shown.personId) };
  return { ...sheet, seen: markSeen(sheet, shown.key) };
}

// --- la première question ------------------------------------------------------------------------

const OPENERS: Record<LineKind, string> = {
  experience: "Raconte-moi ce poste comme à un recruteur : l'équipe, ce qu'on t'a confié, et ce que tu as fait, toi.",
  bullet: "Sur cette ligne : qu'as-tu fait exactement, toi, et comment as-tu mesuré le résultat ?",
  project: "Ce projet en deux phrases : pourquoi l'as-tu lancé, et qu'as-tu construit toi-même ?",
  education: "Qu'est-ce que tu retiens de cette formation pour les postes que tu vises : un cours, un projet, une difficulté ?",
  skills: "Pour chaque outil de cette ligne : où l'as-tu vraiment utilisé, et pour faire quoi ?",
  activity: "Qu'as-tu fait dans cette activité, concrètement, et qu'est-ce que ça dit de toi à un recruteur ?",
};

/** La première question de Kairo, posée sans appeler l'IA (elle n'est pas enregistrée). */
export const openerFor = (kind: LineKind): string => OPENERS[kind];

/** Une Fiche vide de tout (rien dit, rien rangé, rien écrit). */
export const ficheIsEmpty = (v: FicheView): boolean => v.count === 0;

export { same as sameText };
