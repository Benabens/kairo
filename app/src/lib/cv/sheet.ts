/**
 * « Mon CV » — la Fiche d'une Ligne (module pur) : ce que la personne a écrit (`sheet`), ce
 * que le modèle propose (`proposal`), et la vue qui les réunit.
 *
 * Trois règles, vérifiées par le code :
 *   1. le texte de la personne n'est jamais remplacé : une partie qu'elle a écrite cache la
 *      proposition ; une proposition qu'elle a gardée, modifiée ou écartée ne revient plus
 *      (`seen`), même si elle retire ensuite son texte ;
 *   2. un fait proposé cite sa Source (une Ligne du CV ou ce que la personne a écrit), et la
 *      citation doit y être encore ; sinon la proposition est « à confirmer » ;
 *   3. un nombre vient d'une Source (`addedNumbers`, la règle de scraper/apply/figures.py) ;
 *      sinon la proposition est « à confirmer » et le nombre est nommé. Le worker a déjà jeté
 *      tout texte au nombre inventé : ici, c'est la ligne corrigée depuis qui est rattrapée.
 *
 * Les liens ne sont jamais proposés par le modèle : seulement ceux écrits dans le CV.
 */
import { addedNumbers } from "./numbers";
import { urlsIn, type LineKind } from "./split";

export const STORY_PARTS = ["situation", "goal", "action", "result"] as const;
export type StoryPart = (typeof STORY_PARTS)[number];
export const STORY_LABEL: Record<StoryPart, string> = { situation: "Situation", goal: "Objectif", action: "Ce que j'ai fait", result: "Résultat" };

/** La première ligne d'un texte (une entrée tient parfois sur deux : organisation, puis rôle). */
export const firstLine = (text: string): string => text.split("\n")[0];

/** Un identifiant pour un élément que la personne ajoute à une Fiche ou à une Préparation. */
export const newItemId = (): string => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const QUESTION_KINDS = ["technical", "behavioral"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export const LINK_KINDS = ["code", "demo", "article", "company", "other"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** Une Source citée : une Ligne (son id) ou ce que la personne a écrit pour une Ligne (`notes:<id>`). */
export interface SourceRef {
  ref: string;
  quote: string;
}

export interface Figure {
  id: string;
  value: string;
  what: string;
  defend: string;
}
export interface Link {
  id: string;
  url: string;
  label: string;
  kind: LinkKind;
}
export interface Diagram {
  title: string;
  mermaid: string;
}
export interface Question {
  id: string;
  kind: QuestionKind;
  question: string;
  answer: string;
}
export interface Pitfall {
  id: string;
  avoid: string;
  say: string;
  why: string;
}
export interface DontClaim {
  id: string;
  text: string;
  why: string;
}

/** Ce que la personne a écrit ou repris pour une Ligne (colonne `cv_line.sheet`). */
export interface Sheet {
  notes: string;
  story: Partial<Record<StoryPart, string>>;
  figures: Figure[];
  links: Link[];
  diagram: Diagram | null;
  questions: Question[];
  pitfalls: Pitfall[];
  dontClaim: DontClaim[];
  /** Propositions déjà traitées (gardées, modifiées ou écartées) : elles ne reviennent plus. */
  seen: string[];
  /** Ce que la personne écrit dans la Fiche rangée par la Discussion (02/11, lu par `fiche.ts`). */
  items: unknown[];
}

/** Ce que le modèle propose (colonne `cv_line.proposal`, écrite par le worker seul). */
export interface Proposal {
  story: Partial<Record<StoryPart, { text: string; sources: SourceRef[] }>>;
  figures: (Omit<Figure, "id"> & { sources: SourceRef[] })[];
  diagram: (Diagram & { sources: SourceRef[] }) | null;
  questions: (Omit<Question, "id"> & { sources: SourceRef[] })[];
  pitfalls: Omit<Pitfall, "id">[];
  dontClaim: Omit<DontClaim, "id">[];
}

export interface CvLine {
  id: string;
  kind: LineKind;
  section: string | null;
  parentId: string | null;
  text: string;
  sheet: Sheet;
}

export const EMPTY_SHEET: Sheet = {
  notes: "",
  story: {},
  figures: [],
  links: [],
  diagram: null,
  questions: [],
  pitfalls: [],
  dontClaim: [],
  seen: [],
  items: [],
};

export const LIMITS = {
  notes: 6000,
  story: 2000,
  items: 30,
  seen: 500,
  short: 200,
  value: 40,
  label: 120,
  question: 400,
  answer: 3000,
  defend: 1000,
  why: 400,
  url: 500,
  title: 120,
  mermaid: 6000,
  ref: 80,
  quote: 300,
} as const;

// --- lecture bornée ---------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, LIMITS.items) : []);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

function refs(v: unknown): SourceRef[] {
  return list(v)
    .filter(isObj)
    .map((r) => ({ ref: str(r.ref, LIMITS.ref), quote: str(r.quote, LIMITS.quote) }))
    .filter((r) => r.ref && r.quote.trim());
}

function story<T>(v: unknown, read: (part: unknown) => T | null): Partial<Record<StoryPart, T>> {
  const out: Partial<Record<StoryPart, T>> = {};
  if (!isObj(v)) return out;
  for (const part of STORY_PARTS) {
    const got = read(v[part]);
    if (got !== null) out[part] = got;
  }
  return out;
}

const figure = (f: Record<string, unknown>) => ({ value: str(f.value, LIMITS.value).trim(), what: str(f.what, LIMITS.short), defend: str(f.defend, LIMITS.defend) });
const question = (q: Record<string, unknown>) => ({ kind: oneOf(q.kind, QUESTION_KINDS, "technical"), question: str(q.question, LIMITS.question).trim(), answer: str(q.answer, LIMITS.answer) });
const pitfall = (p: Record<string, unknown>) => ({ avoid: str(p.avoid, LIMITS.short).trim(), say: str(p.say, LIMITS.short), why: str(p.why, LIMITS.why) });
const dontClaim = (d: Record<string, unknown>) => ({ text: str(d.text, LIMITS.short * 2).trim(), why: str(d.why, LIMITS.why) });
const withId = (o: Record<string, unknown>) => str(o.id, 60);

export function parseSheet(raw: unknown): Sheet {
  if (!isObj(raw)) return EMPTY_SHEET;
  const d = isObj(raw.diagram) ? { title: str(raw.diagram.title, LIMITS.title), mermaid: str(raw.diagram.mermaid, LIMITS.mermaid) } : null;
  return {
    notes: str(raw.notes, LIMITS.notes),
    story: story(raw.story, (v) => (typeof v === "string" && v.trim() ? v.slice(0, LIMITS.story) : null)),
    figures: list(raw.figures).filter(isObj).map((f) => ({ id: withId(f), ...figure(f) })).filter((f) => f.id && f.value),
    links: list(raw.links)
      .filter(isObj)
      .map((l) => ({ id: withId(l), url: str(l.url, LIMITS.url).trim(), label: str(l.label, LIMITS.label), kind: oneOf(l.kind, LINK_KINDS, "other") }))
      .filter((l) => l.id && /^https?:\/\//i.test(l.url)),
    diagram: d && d.mermaid.trim() ? d : null,
    questions: list(raw.questions).filter(isObj).map((q) => ({ id: withId(q), ...question(q) })).filter((q) => q.id && q.question),
    pitfalls: list(raw.pitfalls).filter(isObj).map((p) => ({ id: withId(p), ...pitfall(p) })).filter((p) => p.id && p.avoid),
    dontClaim: list(raw.dontClaim).filter(isObj).map((x) => ({ id: withId(x), ...dontClaim(x) })).filter((x) => x.id && x.text),
    seen: (Array.isArray(raw.seen) ? raw.seen : []).filter((s): s is string => typeof s === "string").slice(-LIMITS.seen),
    items: Array.isArray(raw.items) ? raw.items.slice(0, 60) : [],
  };
}

export function parseProposal(raw: unknown): Proposal | null {
  if (!isObj(raw)) return null;
  const d = raw.diagram;
  return {
    story: story(raw.story, (v) => (isObj(v) && typeof v.text === "string" && v.text.trim() ? { text: v.text.slice(0, LIMITS.story), sources: refs(v.sources) } : null)),
    figures: list(raw.figures).filter(isObj).map((f) => ({ ...figure(f), sources: refs(f.sources) })).filter((f) => f.value),
    diagram: isObj(d) && typeof d.mermaid === "string" && d.mermaid.trim() ? { title: str(d.title, LIMITS.title), mermaid: str(d.mermaid, LIMITS.mermaid), sources: refs(d.sources) } : null,
    questions: list(raw.questions).filter(isObj).map((q) => ({ ...question(q), sources: refs(q.sources) })).filter((q) => q.question),
    pitfalls: list(raw.pitfalls).filter(isObj).map(pitfall).filter((p) => p.avoid),
    dontClaim: list(raw.dontClaim).filter(isObj).map(dontClaim).filter((x) => x.text),
  };
}

// --- sources ----------------------------------------------------------------------------

/** Ce que la personne a écrit pour une Ligne, tel que le modèle le lit comme Source. */
export function personText(sheet: Sheet): string {
  return [
    sheet.notes,
    ...STORY_PARTS.map((p) => sheet.story[p] ?? ""),
    ...sheet.figures.map((f) => [f.value, f.what, f.defend].filter((s) => s.trim()).join(" — ")),
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}

/** Texte comparable : casse, accents, apostrophes, tirets et espaces ramenés à une forme. */
export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** La citation est-elle dans la source ? Les morceaux séparés par « … » doivent y être dans l'ordre. */
export function quoteIn(source: string, quote: string): boolean {
  const hay = foldText(source);
  const parts = foldText(quote)
    .split(/\s*(?:…|\.\.\.)\s*/)
    .filter(Boolean);
  if (parts.length === 0 || parts.join("").replace(/[^a-z0-9]/g, "").length < 3) return false;
  let from = 0;
  for (const part of parts) {
    const at = hay.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return true;
}

export interface Grounding {
  /** Rien de vérifié pour ce fait (aucune citation trouvée), ou un nombre sans source. */
  toConfirm: boolean;
  /** Les sources dont la citation est encore là. */
  sources: SourceRef[];
  /** Les nombres qu'aucune source ne contient. */
  missingNumbers: string[];
}

type Corpus = Map<string, string>;

/** Le profil candidat n'est lu que par le worker (il y a vérifié la citation) : l'écran garde la
 * source, et n'admet que les nombres écrits dans la citation elle-même. */
export const PROFILE_REF = "profile";

function grounding(text: string, sources: SourceRef[], corpus: Corpus, context: string[], needsSource: boolean): Grounding {
  const valid = sources.filter((s) => {
    if (s.ref === PROFILE_REF) return true;
    const src = corpus.get(s.ref);
    return src !== undefined && quoteIn(src, s.quote);
  });
  const missingNumbers = addedNumbers(text, ...context, ...valid.map((s) => (s.ref === PROFILE_REF ? s.quote : (corpus.get(s.ref) ?? ""))));
  return { toConfirm: (needsSource && valid.length === 0) || missingNumbers.length > 0, sources: valid, missingNumbers };
}

// --- la vue -----------------------------------------------------------------------------

export type SectionName = "figures" | "links" | "questions" | "pitfalls" | "dontClaim";
export type SectionValues = {
  figures: Figure;
  links: Link;
  questions: Question;
  pitfalls: Pitfall;
  dontClaim: DontClaim;
};

/** Un élément montré : écrit par la personne, proposé par le modèle, ou lu dans le CV (liens). */
export type Shown<T> =
  | { key: string; by: "you"; value: T }
  | { key: string; by: "model"; value: T; grounding: Grounding }
  | { key: string; by: "cv"; value: T };

export type StoryShown = Shown<string> & { part: StoryPart };
export type DiagramShown = Shown<Diagram>;

export interface SheetView {
  story: Record<StoryPart, StoryShown | null>;
  figures: Shown<Figure>[];
  links: Shown<Link>[];
  diagram: DiagramShown | null;
  questions: Shown<Question>[];
  pitfalls: Shown<Pitfall>[];
  dontClaim: Shown<DontClaim>[];
}

const keyOf = (prefix: string, ...parts: string[]): string => `${prefix}:${foldText(parts.join(" ")).slice(0, 120)}`;

function hashId(key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i += 1) h = ((h << 5) + h + key.charCodeAt(i)) | 0;
  return `k${(h >>> 0).toString(36)}`;
}

function linkKind(url: string): LinkKind {
  return /github\.com|gitlab\.com|bitbucket\.org/i.test(url) ? "code" : "other";
}

function linkLabel(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").slice(0, LIMITS.label);
}

/** La Fiche telle qu'elle s'affiche : la personne d'abord, puis ce qui reste de la proposition. */
export function sheetView(line: CvLine, proposal: Proposal | null, lines: CvLine[]): SheetView {
  const all = lines.map((l) => (l.id === line.id ? line : l));
  const corpus: Corpus = new Map();
  for (const l of all) {
    corpus.set(l.id, l.text);
    corpus.set(`notes:${l.id}`, personText(l.sheet));
  }
  const parent = line.parentId ? all.find((l) => l.id === line.parentId) : undefined;
  const children = all.filter((l) => l.parentId === line.id);
  const context = [line.text, personText(line.sheet), ...(parent ? [parent.text, personText(parent.sheet)] : []), ...children.map((c) => c.text)];
  const seen = new Set(line.sheet.seen);
  const sheet = line.sheet;
  const p = proposal ?? parseProposal({})!;

  const storyView = Object.fromEntries(
    STORY_PARTS.map((part): [StoryPart, StoryShown | null] => {
      const mine = sheet.story[part]?.trim();
      if (mine) return [part, { key: `story:${part}`, by: "you", value: sheet.story[part]!, part }];
      const prop = p.story[part];
      if (!prop) return [part, null];
      const key = keyOf(`story:${part}`, prop.text);
      if (seen.has(key)) return [part, null];
      return [part, { key, by: "model", value: prop.text, part, grounding: grounding(prop.text, prop.sources, corpus, context, true) }];
    }),
  ) as Record<StoryPart, StoryShown | null>;

  const figures: Shown<Figure>[] = sheet.figures.map((f) => ({ key: `fig:${f.id}`, by: "you", value: f }));
  const myFigures = new Set(sheet.figures.map((f) => keyOf("fig", f.value, f.what)));
  for (const f of p.figures) {
    const key = keyOf("fig", f.value, f.what);
    if (seen.has(key) || myFigures.has(key)) continue;
    const value = { id: hashId(key), value: f.value, what: f.what, defend: f.defend };
    figures.push({ key, by: "model", value, grounding: grounding(`${f.value} ${f.what} ${f.defend}`, f.sources, corpus, context, true) });
  }

  const links: Shown<Link>[] = sheet.links.map((l) => ({ key: `link:${l.id}`, by: "you", value: l }));
  const myUrls = new Set(sheet.links.map((l) => l.url.replace(/\/$/, "").toLowerCase()));
  for (const url of urlsIn([line.text, ...children.map((c) => c.text)].join("\n"))) {
    const key = `link:${url.toLowerCase()}`;
    if (seen.has(key) || myUrls.has(url.replace(/\/$/, "").toLowerCase())) continue;
    links.push({ key, by: "cv", value: { id: hashId(key), url, label: linkLabel(url), kind: linkKind(url) } });
  }

  let diagram: DiagramShown | null = null;
  if (sheet.diagram?.mermaid.trim()) diagram = { key: "diagram", by: "you", value: sheet.diagram };
  else if (p.diagram) {
    const key = keyOf("diagram", p.diagram.mermaid).slice(0, 90);
    if (!seen.has(key)) {
      const { sources, ...value } = p.diagram;
      diagram = { key, by: "model", value, grounding: grounding(`${value.title}\n${value.mermaid}`, sources, corpus, context, true) };
    }
  }

  const questions: Shown<Question>[] = sheet.questions.map((q) => ({ key: `q:${q.id}`, by: "you", value: q }));
  const myQuestions = new Set(sheet.questions.map((q) => keyOf("q", q.question)));
  for (const q of p.questions) {
    const key = keyOf("q", q.question);
    if (seen.has(key) || myQuestions.has(key)) continue;
    const { sources, ...rest } = q;
    const claim = rest.answer.trim() !== "";
    questions.push({ key, by: "model", value: { id: hashId(key), ...rest }, grounding: grounding(rest.answer, sources, corpus, context, claim) });
  }

  // Pièges et « à ne pas affirmer » sont des conseils, pas des faits : seuls leurs nombres se vérifient.
  const advice = <T extends { id: string }>(mine: T[], prefix: string, main: (v: Omit<T, "id">) => string, theirs: Omit<T, "id">[], text: (v: Omit<T, "id">) => string): Shown<T>[] => {
    const out: Shown<T>[] = mine.map((m) => ({ key: `${prefix}:${m.id}`, by: "you", value: m }));
    const taken = new Set(mine.map((m) => keyOf(prefix, main(m))));
    for (const t of theirs) {
      const key = keyOf(prefix, main(t));
      if (seen.has(key) || taken.has(key)) continue;
      out.push({ key, by: "model", value: { id: hashId(key), ...t } as T, grounding: grounding(text(t), [], corpus, context, false) });
    }
    return out;
  };

  return {
    story: storyView,
    figures,
    links,
    diagram,
    questions,
    pitfalls: advice(sheet.pitfalls, "pit", (v) => v.avoid, p.pitfalls, (v) => `${v.avoid} ${v.say} ${v.why}`),
    dontClaim: advice(sheet.dontClaim, "no", (v) => v.text, p.dontClaim, (v) => `${v.text} ${v.why}`),
  };
}

// --- les gestes de la personne (purs : ils rendent une nouvelle Fiche) -------------------

const markSeen = (sheet: Sheet, key: string): string[] => [...sheet.seen.filter((k) => k !== key), key].slice(-LIMITS.seen);

export function setNotes(sheet: Sheet, notes: string): Sheet {
  return { ...sheet, notes: notes.slice(0, LIMITS.notes) };
}

/** Écrire une partie de l'Histoire ; un texte vide la retire. */
export function setStory(sheet: Sheet, part: StoryPart, text: string): Sheet {
  const next = { ...sheet.story };
  if (text.trim()) next[part] = text.slice(0, LIMITS.story);
  else delete next[part];
  return { ...sheet, story: next };
}

export function setDiagram(sheet: Sheet, diagram: Diagram | null): Sheet {
  return { ...sheet, diagram: diagram && diagram.mermaid.trim() ? { title: diagram.title.slice(0, LIMITS.title), mermaid: diagram.mermaid.slice(0, LIMITS.mermaid) } : null };
}

/** Ajouter ou remplacer (même id) un élément d'une liste de la Fiche. */
export function editItem<S extends SectionName>(sheet: Sheet, section: S, item: SectionValues[S]): Sheet {
  const current = sheet[section] as SectionValues[S][];
  const at = current.findIndex((x) => x.id === item.id);
  const next = at >= 0 ? current.map((x, i) => (i === at ? item : x)) : [...current, item].slice(-LIMITS.items);
  return { ...sheet, [section]: next };
}

export function removeItem(sheet: Sheet, section: SectionName, id: string): Sheet {
  return { ...sheet, [section]: (sheet[section] as { id: string }[]).filter((x) => x.id !== id) };
}

/** Écarter une proposition : elle ne revient plus. */
export function dismiss(sheet: Sheet, key: string): Sheet {
  return { ...sheet, seen: markSeen(sheet, key) };
}

function sectionOf(shown: { key: string }): SectionName | "story" | "diagram" {
  const prefix = shown.key.split(":")[0];
  if (prefix === "fig") return "figures";
  if (prefix === "link") return "links";
  if (prefix === "q") return "questions";
  if (prefix === "pit") return "pitfalls";
  if (prefix === "no") return "dontClaim";
  if (prefix === "diagram") return "diagram";
  return "story";
}

/** Garder une proposition (ou un lien lu dans le CV) : elle devient le texte de la personne. */
export function keep(sheet: Sheet, shown: Shown<unknown> & { part?: StoryPart }): Sheet {
  if (shown.by === "you") return sheet;
  const section = sectionOf(shown);
  const seen = markSeen(sheet, shown.key);
  if (section === "story") return shown.part ? { ...setStory(sheet, shown.part, shown.value as string), seen } : sheet;
  if (section === "diagram") return { ...setDiagram(sheet, shown.value as Diagram), seen };
  return { ...editItem(sheet, section, shown.value as SectionValues[typeof section]), seen };
}
