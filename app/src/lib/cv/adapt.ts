/**
 * « Mon CV » adapté à une offre — module pur (migration 179, glossaire : CONTEXT.md).
 *
 * L'Adaptation part TOUJOURS du CV de base copié au moment du jury (`base`), jamais d'une
 * Version adaptée précédente. Le Jury (worker, `scraper/cv_jury.py`) a déjà ancré chaque
 * Correction : un nombre, un lien ou une note scolaire sans Source l'ont fait écarter ; un terme
 * sans Source la laisse « à confirmer ». Ici :
 *   1. rien n'est appliqué sans Décision : seule une Correction gardée ou modifiée entre dans la
 *      Version adaptée ; une Correction « à confirmer » ne se garde qu'avec « Je confirme » ;
 *   2. une seule Correction de texte par Ligne : en garder une écarte l'autre (`decide`) ;
 *   3. la Version adaptée se calcule toujours de la même façon (`adaptedVersion`), pour
 *      l'aperçu comme pour le PDF ; son empreinte dit si le PDF composé la suit encore.
 */
import type { LineKind } from "./split";

export type Judge = "ats" | "recruiter" | "manager" | "request";
export const JUDGES: readonly Judge[] = ["ats", "recruiter", "manager"];
export type Severity = "blocking" | "important" | "minor";
export const SEVERITIES: readonly Severity[] = ["blocking", "important", "minor"];
export type TextAction = "rewrite" | "clarify";
/** Deux Demandes en plus par passe du jury (la base le garde aussi, `cv_jury_request_more`). */
export const MAX_REQUESTS = 2;

export type Correction =
  | { action: TextAction; text: string; unsourced: string[]; from: Record<string, string> }
  | { action: "move"; before: string | null; after: string | null; scope: "line" | "section" }
  | { action: "remove" };

/** Pourquoi le Jury n'a pas pu proposer de Correction honnête. */
export type DroppedWhy = "number" | "skill" | "link" | "grade" | "move" | "contact";

export interface Objection {
  id: string;
  /** La Ligne visée (son id dans le CV de base) ; null : tout le CV. */
  line: string | null;
  /** null : une Correction tirée de la Demande en plus. */
  severity: Severity | null;
  judges: Judge[];
  /** Chaque Juge, sa raison et SA Gravité (une Objection fondue garde la plus haute ; témoin d'avant le 03/11 : sans). */
  reasons: { judge: Judge; reason: string; severity?: Severity }[];
  correction: Correction | null;
  dropped?: { why: DroppedWhy; terms: string[] };
}

export type Choice = "keep" | "dismiss" | "edit";
export interface Decision {
  choice: Choice;
  /** Le texte de la personne (Modifier). */
  text?: string;
  /** « Je confirme » : la personne affirme ce que les Sources ne disaient pas. */
  confirmed?: boolean;
  /** Écartée parce qu'une autre Correction de la même Ligne a été gardée. */
  replacedBy?: string;
}
export type Decisions = Record<string, Decision>;

/** Une Correction écrite par la personne elle-même (édition à la main, jamais « à confirmer »). */
export interface ManualCorrection {
  id: string;
  line: string;
  correction: Correction;
}

export interface BaseLine {
  id: string;
  position: number;
  kind: LineKind;
  section: string | null;
  parentId: string | null;
  text: string;
}

export interface Header {
  name: string;
  contacts: string[];
}

export type JuryStatus = "queued" | "done" | "quota" | "cap" | "closed" | "error";

/** offer : une Adaptation à une offre ; base : le Crible, sans offre, contre les Cibles (198). */
export type Scope = "offer" | "base";

/** Les Cibles copiées par la base au moment du Crible (intitulé recherché, mots-clés, entreprises). */
export interface Targets {
  headline: string;
  keywords: string[];
  companies: { company: string; tier: 1 | 2 }[];
}

/** everywhere : vaut pour toutes les candidatures ; here : propre à cette offre (ou à ces Cibles). */
export type BattleScope = "everywhere" | "here";
export interface BattleStep {
  id: string;
  scope: BattleScope | null;
  why: string;
}

export interface Adaptation {
  id: string;
  /** Vide pour le Crible. */
  opportunityId: string;
  scope: Scope;
  targets: Targets;
  /** Le verdict de chaque Juge, dans ses mots (le worker ; absent : celui de la Gravité). */
  verdicts: Partial<Record<Judge, string>>;
  /** L'ordre de bataille du chef du jury (les Corrections les plus rentables d'abord). */
  battle: BattleStep[];
  /** Le Crible appliqué au CV de base, quand. */
  appliedAt: string | null;
  base: BaseLine[];
  baseAt: string | null;
  juryStatus: JuryStatus | null;
  juryAt: string | null;
  juryRetryAt: string | null;
  objections: Objection[];
  request: string;
  requestStatus: JuryStatus | null;
  requestCount: number;
  requestCorrections: Objection[];
  decisions: Decisions;
  manual: ManualCorrection[];
  header: Header;
  pdfAt: string | null;
  pdfDigest: string | null;
}

/** Ce qui s'applique : une Ligne, un geste. */
export interface Applied {
  line: string;
  correction: Correction;
}

/** Une Ligne de la Version adaptée ; `change` : ce qui l'a touchée. */
export interface AdaptedLine extends BaseLine {
  change: "rewrite" | "clarify" | "move" | null;
}

// --- relire ce que la base rend ----------------------------------------------------------------

const KINDS = new Set<LineKind>(["education", "experience", "bullet", "project", "skills", "activity"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const STATUSES = new Set<JuryStatus>(["queued", "done", "quota", "cap", "closed", "error"]);
const JUDGE_SET = new Set<Judge>(["ats", "recruiter", "manager", "request"]);
const WHY = new Set<DroppedWhy>(["number", "skill", "link", "grade", "move", "contact"]);

export function parseCorrection(v: unknown): Correction | null {
  if (!isObj(v)) return null;
  if (v.action === "remove") return { action: "remove" };
  if (v.action === "move") {
    const before = strOrNull(v.before);
    const after = strOrNull(v.after);
    if (!before === !after) return null;
    return { action: "move", before, after, scope: v.scope === "section" ? "section" : "line" };
  }
  if ((v.action === "rewrite" || v.action === "clarify") && str(v.text).trim()) {
    const from = isObj(v.from) ? Object.fromEntries(Object.entries(v.from).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
    return { action: v.action, text: str(v.text).trim().slice(0, 2000), unsourced: strings(v.unsourced), from };
  }
  return null;
}

function parseObjection(v: unknown): Objection | null {
  if (!isObj(v) || !str(v.id)) return null;
  const judges = strings(v.judges).filter((j): j is Judge => JUDGE_SET.has(j as Judge));
  const reasons = (Array.isArray(v.reasons) ? v.reasons : [])
    .filter(isObj)
    .map((r) => ({ judge: str(r.judge) as Judge, reason: str(r.reason), ...(SEVERITIES.includes(r.severity as Severity) ? { severity: r.severity as Severity } : {}) }))
    .filter((r) => JUDGE_SET.has(r.judge) && r.reason);
  const request = judges.includes("request");
  const severity = request ? null : SEVERITIES.includes(v.severity as Severity) ? (v.severity as Severity) : "minor";
  const dropped = isObj(v.dropped) && WHY.has(v.dropped.why as DroppedWhy) ? { why: v.dropped.why as DroppedWhy, terms: strings(v.dropped.terms) } : undefined;
  return { id: str(v.id), line: strOrNull(v.line), severity, judges, reasons, correction: parseCorrection(v.correction), ...(dropped ? { dropped } : {}) };
}

const objections = (v: unknown): Objection[] => (Array.isArray(v) ? v.map(parseObjection).filter((o): o is Objection => o !== null) : []);

function parseDecisions(v: unknown): Decisions {
  if (!isObj(v)) return {};
  const out: Decisions = {};
  for (const [id, d] of Object.entries(v)) {
    if (!isObj(d) || !["keep", "dismiss", "edit"].includes(str(d.choice))) continue;
    const decision: Decision = { choice: d.choice as Choice };
    if (typeof d.text === "string") decision.text = d.text.slice(0, 2000);
    if (d.confirmed === true) decision.confirmed = true;
    if (typeof d.replacedBy === "string") decision.replacedBy = d.replacedBy;
    out[id] = decision;
  }
  return out;
}

function parseBase(v: unknown): BaseLine[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(isObj)
    .filter((r) => typeof r.id === "string" && typeof r.text === "string" && KINDS.has(r.kind as LineKind))
    .map((r) => ({ id: r.id as string, position: Number(r.position) || 0, kind: r.kind as LineKind, section: strOrNull(r.section), parentId: strOrNull(r.parent_id), text: r.text as string }))
    .sort((a, b) => a.position - b.position);
}

/** Les coordonnées écrites sur une ligne, séparées par « · » ou « | ». */
export const contactsOf = (text: string): string[] =>
  text
    .split(/\s*[·|]\s*/)
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 8);

export function parseHeader(v: unknown): Header {
  if (!isObj(v)) return { name: "", contacts: [] };
  return { name: str(v.name).slice(0, 120), contacts: strings(v.contacts).map((c) => c.slice(0, 120)).slice(0, 8) };
}

export function parseTargets(v: unknown): Targets {
  if (!isObj(v)) return { headline: "", keywords: [], companies: [] };
  return {
    headline: str(v.headline).slice(0, 200),
    keywords: strings(v.keywords).slice(0, 30),
    companies: (Array.isArray(v.companies) ? v.companies : [])
      .filter(isObj)
      .filter((c) => str(c.company).trim())
      .map((c) => ({ company: str(c.company).slice(0, 120), tier: (c.tier === 1 ? 1 : 2) as 1 | 2 }))
      .slice(0, 60),
  };
}

function parseVerdicts(v: unknown): Partial<Record<Judge, string>> {
  if (!isObj(v)) return {};
  return Object.fromEntries(JUDGES.filter((j) => typeof v[j] === "string" && (v[j] as string).trim()).map((j) => [j, (v[j] as string).slice(0, 240)]));
}

function parseBattle(v: unknown): BattleStep[] {
  return (Array.isArray(v) ? v : [])
    .filter(isObj)
    .filter((b) => str(b.id))
    .map((b): BattleStep => ({ id: str(b.id), scope: b.scope === "everywhere" || b.scope === "here" ? b.scope : null, why: str(b.why).slice(0, 300) }))
    .slice(0, 6);
}

export function parseAdaptation(row: Record<string, unknown>): Adaptation {
  const status = (s: unknown): JuryStatus | null => (STATUSES.has(s as JuryStatus) ? (s as JuryStatus) : null);
  return {
    id: str(row.id),
    opportunityId: str(row.opportunity_id),
    scope: row.scope === "base" ? "base" : "offer",
    targets: parseTargets(row.targets),
    verdicts: parseVerdicts(row.verdicts),
    battle: parseBattle(row.battle),
    appliedAt: strOrNull(row.applied_at),
    base: parseBase(row.base),
    baseAt: strOrNull(row.base_at),
    juryStatus: status(row.jury_status),
    juryAt: strOrNull(row.jury_at),
    juryRetryAt: strOrNull(row.jury_retry_at),
    objections: objections(row.objections),
    request: str(row.request),
    requestStatus: status(row.request_status),
    requestCount: Number(row.request_count) || 0,
    requestCorrections: objections(row.request_corrections),
    decisions: parseDecisions(row.decisions),
    manual: (Array.isArray(row.manual) ? row.manual : [])
      .filter(isObj)
      .map((m) => ({ id: str(m.id), line: str(m.line), correction: parseCorrection(m.correction) }))
      .filter((m): m is ManualCorrection => Boolean(m.id && m.line && m.correction)),
    header: parseHeader(row.header),
    pdfAt: strOrNull(row.pdf_at),
    pdfDigest: strOrNull(row.pdf_digest),
  };
}

// --- décider ---------------------------------------------------------------------------------

export const isText = (c: Correction | null | undefined): c is Extract<Correction, { action: TextAction }> => c?.action === "rewrite" || c?.action === "clarify";

const foldWord = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Les mots « à confirmer » d'une Correction encore présents dans un texte (celui que la personne garde). */
export function stillUnsourced(objection: Objection, text: string): string[] {
  const c = objection.correction;
  if (!isText(c)) return [];
  const folded = foldWord(text);
  return c.unsourced.filter((w) => {
    const word = foldWord(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${word}(?=$|[^\\p{L}\\p{N}])`, "u").test(folded);
  });
}

/** La Correction ajoute un mot que rien dans les Sources ne prouve : « Je confirme » ou rien. */
export const needsConfirm = (o: Objection): boolean => isText(o.correction) && o.correction.unsourced.length > 0;

/**
 * Une Correction peut-elle entrer ? Garder ce qui est « à confirmer » demande « Je confirme » ;
 * la modifier aussi, tant que le texte gardé contient encore un mot sans Source.
 */
export function readyToKeep(objection: Objection, decision: Decision | undefined): boolean {
  if (!decision || decision.choice === "dismiss") return false;
  if (decision.choice === "edit") {
    const text = decision.text?.trim() ?? "";
    return Boolean(text) && objection.line !== null && (stillUnsourced(objection, text).length === 0 || decision.confirmed === true);
  }
  if (!objection.correction) return false;
  return !needsConfirm(objection) || decision.confirmed === true;
}

/** Décidée : écartée, modifiée, ou gardée telle qu'elle peut entrer (« Je confirme » compris). */
export const isDecided = (o: Objection, d: Decision | undefined): boolean => Boolean(d) && (d!.choice !== "keep" || readyToKeep(o, d));

/** Le geste d'une Correction une fois décidée : « Modifier » en fait toujours un texte. */
export type Gesture = "text" | "move" | "remove";
const gestureOfCorrection = (c: Correction | null | undefined): Gesture | null => (isText(c) ? "text" : (c?.action ?? null));
export function gestureOf(o: Objection, d?: Decision): Gesture | null {
  return d?.choice === "edit" ? "text" : gestureOfCorrection(o.correction);
}

/**
 * Deux gestes sur une même Ligne qui ne peuvent pas entrer ensemble : deux textes, deux
 * déplacements, ou un retrait face à autre chose (un texte et un déplacement, eux, s'ajoutent).
 */
export function clash(a: Gesture | null, b: Gesture | null): boolean {
  if (!a || !b) return false;
  return a === b ? a !== "remove" : a === "remove" || b === "remove";
}

/**
 * Une Décision de plus. Garder (ou modifier) une Correction écarte les Corrections déjà gardées sur
 * la même Ligne qui ne peuvent pas entrer avec elle (`clash`) : « Remplacée par une autre ».
 */
export function decide(decisions: Decisions, all: Objection[], id: string, decision: Decision): Decisions {
  const next: Decisions = { ...decisions, [id]: decision };
  const target = all.find((o) => o.id === id);
  if (!target?.line || decision.choice === "dismiss") return next;
  const mine = gestureOf(target, decision);
  for (const other of all) {
    if (other.id === id || other.line !== target.line) continue;
    const d = next[other.id];
    if (d && d.choice !== "dismiss" && clash(mine, gestureOf(other, d))) next[other.id] = { choice: "dismiss", replacedBy: id };
  }
  return next;
}

/**
 * Trancher un Conflit : la Correction choisie entre, les autres membres qui ne peuvent pas entrer
 * avec elle sont écartés (« Remplacée par une autre »), décidés ou non.
 */
export function settle(decisions: Decisions, all: Objection[], members: Objection[], id: string, decision: Decision): Decisions {
  const next = decide(decisions, all, id, decision);
  const chosen = members.find((m) => m.id === id);
  if (!chosen) return next;
  const mine = gestureOf(chosen, decision);
  for (const m of members) if (m.id !== id && !next[m.id] && clash(mine, gestureOf(m))) next[m.id] = { choice: "dismiss", replacedBy: id };
  return next;
}

/** Annuler une Décision : celles qu'elle avait remplacées redeviennent à décider. */
export function undecide(decisions: Decisions, id: string): Decisions {
  return Object.fromEntries(Object.entries(decisions).filter(([k, d]) => k !== id && d.replacedBy !== id));
}

/** Ce que la personne a décidé et écrit : ce que la base enregistre d'un coup. */
export interface Choices {
  decisions: Decisions;
  manual: ManualCorrection[];
}

/** La correction à la main d'une Ligne qui ne peut pas entrer avec ce que la personne vient de garder sort : la décision la plus récente l'emporte, et se voit. */
function dropClashingManual(manual: ManualCorrection[], target: Objection | undefined, d: Decision): ManualCorrection[] {
  if (!target?.line || d.choice === "dismiss") return manual;
  const mine = gestureOf(target, d);
  return manual.filter((m) => m.line !== target.line || !clash(mine, gestureOfCorrection(m.correction)));
}

/** Une Décision (ou son annulation, `null`) sur une Objection, appliquée aux choix de la personne. */
export function choose(c: Choices, all: Objection[], id: string, d: Decision | null): Choices {
  if (!d) return { decisions: undecide(c.decisions, id), manual: c.manual };
  return { decisions: decide(c.decisions, all, id, d), manual: dropClashingManual(c.manual, all.find((o) => o.id === id), d) };
}

/** Trancher un Conflit, appliqué aux choix de la personne. */
export function chooseInConflict(c: Choices, all: Objection[], members: Objection[], id: string, d: Decision): Choices {
  return { decisions: settle(c.decisions, all, members, id, d), manual: dropClashingManual(c.manual, all.find((o) => o.id === id), d) };
}

/** Une correction à la main : elle écarte la Correction gardée de cette Ligne qui ne peut pas entrer avec elle. */
export function addManual(c: Choices, all: Objection[], m: ManualCorrection): Choices {
  const mine = gestureOfCorrection(m.correction);
  const decisions = { ...c.decisions };
  for (const o of all) {
    const d = decisions[o.id];
    if (o.line === m.line && d && d.choice !== "dismiss" && clash(mine, gestureOf(o, d))) decisions[o.id] = { choice: "dismiss", replacedBy: m.id };
  }
  return { decisions, manual: [...c.manual, m] };
}

/**
 * Remettre une Ligne comme dans le CV de base : ses corrections à la main s'en vont, ses retraits
 * gardés redeviennent à décider — et ceux de son entrée, qui l'emportait avec elle.
 */
export function restoreLine(c: Choices, all: Objection[], base: BaseLine[], lineId: string): Choices {
  const line = base.find((b) => b.id === lineId);
  const lines = new Set([lineId, ...(line?.parentId ? [line.parentId] : [])]);
  // Seuls les retraits GARDÉS repartent : un retrait déjà écarté reste écarté.
  const keptRemove = (id: string, d: Decision) => d.choice === "keep" && all.some((o) => o.id === id && o.line !== null && lines.has(o.line) && o.correction?.action === "remove");
  const parentRemovedByHand = (m: ManualCorrection) => m.line !== lineId && lines.has(m.line) && m.correction.action === "remove";
  return {
    decisions: Object.fromEntries(Object.entries(c.decisions).filter(([id, d]) => !keptRemove(id, d))),
    manual: c.manual.filter((m) => m.line !== lineId && !parentRemovedByHand(m)),
  };
}

/** Ce qui entre dans la Version adaptée : les Corrections décidées, dans l'ordre (Jury, Demande, personne). */
export function effectiveCorrections(a: { objections: Objection[]; requestCorrections: Objection[]; decisions: Decisions; manual: ManualCorrection[] }): Applied[] {
  const out: Applied[] = [];
  for (const o of [...a.objections, ...a.requestCorrections]) {
    const d = a.decisions[o.id];
    if (!o.line || !readyToKeep(o, d)) continue;
    if (d!.choice === "edit") {
      out.push({ line: o.line, correction: { action: "rewrite", text: d!.text!.trim(), unsourced: [], from: {} } });
    } else if (o.correction) {
      out.push({ line: o.line, correction: o.correction });
    }
  }
  for (const m of a.manual) out.push({ line: m.line, correction: m.correction });
  return out;
}

// --- appliquer ---------------------------------------------------------------------------------

interface Block {
  head: AdaptedLine;
  bullets: AdaptedLine[];
}
interface Section {
  title: string | null;
  blocks: Block[];
}

/** Le CV en rubriques, entrées et puces (une puce sans entrée suit l'entrée qui la précède). */
export function sectionsOf(lines: (BaseLine | AdaptedLine)[]): Section[] {
  const sections: Section[] = [];
  const blockOf = new Map<string, Block>();
  for (const raw of lines) {
    const line: AdaptedLine = { change: null, ...raw };
    let section = sections.find((s) => s.title === line.section);
    if (line.kind === "bullet") {
      const block = (line.parentId && blockOf.get(line.parentId)) || section?.blocks.at(-1) || sections.at(-1)?.blocks.at(-1);
      if (block) {
        block.bullets.push(line);
        continue;
      }
    }
    if (!section) {
      section = { title: line.section, blocks: [] };
      sections.push(section);
    }
    const block = { head: line, bullets: [] };
    section.blocks.push(block);
    blockOf.set(line.id, block);
  }
  return sections;
}

function place<T>(list: T[], item: T, anchor: T, after: boolean): T[] {
  const rest = list.filter((x) => x !== item);
  const at = rest.indexOf(anchor);
  if (at < 0) return list;
  rest.splice(after ? at + 1 : at, 0, item);
  return rest;
}

/** La Version adaptée : le CV de base, les Corrections appliquées (textes et retraits d'abord, puis déplacements). */
export function adaptedVersion(base: BaseLine[], applied: Applied[]): AdaptedLine[] {
  const removed = new Set(applied.filter((a) => a.correction.action === "remove").map((a) => a.line));
  const texts = new Map<string, { text: string; action: TextAction }>();
  for (const a of applied) if (a.correction.action === "rewrite" || a.correction.action === "clarify") texts.set(a.line, { text: a.correction.text, action: a.correction.action });
  const kept = base
    .filter((l) => !removed.has(l.id) && !(l.parentId && removed.has(l.parentId)))
    .map<AdaptedLine>((l) => {
      const t = texts.get(l.id);
      return { ...l, text: t?.text ?? l.text, change: t?.action ?? null };
    });
  let sections = sectionsOf(kept);
  const moved = new Set<string>();
  for (const a of applied) {
    const c = a.correction;
    if (c.action !== "move") continue;
    const anchorId = c.before ?? c.after;
    const after = c.before === null;
    const sectionOf = (id: string) => sections.find((s) => s.blocks.some((b) => b.head.id === id || b.bullets.some((x) => x.id === id)));
    const from = sectionOf(a.line);
    const to = anchorId ? sectionOf(anchorId) : undefined;
    if (!from || !to) continue;
    if (c.scope === "section") {
      if (from !== to) sections = place(sections, from, to, after);
      moved.add(a.line);
      continue;
    }
    const block = from.blocks.find((b) => b.head.id === a.line);
    const anchorBlock = to.blocks.find((b) => b.head.id === anchorId);
    if (block && anchorBlock && from === to) {
      from.blocks = place(from.blocks, block, anchorBlock, after);
      moved.add(a.line);
      continue;
    }
    const parent = from.blocks.find((b) => b.bullets.some((x) => x.id === a.line));
    const bullet = parent?.bullets.find((x) => x.id === a.line);
    const anchorBullet = parent?.bullets.find((x) => x.id === anchorId);
    if (parent && bullet && anchorBullet) {
      parent.bullets = place(parent.bullets, bullet, anchorBullet, after);
      moved.add(a.line);
    }
  }
  const flat = sections.flatMap((s) => s.blocks.flatMap((b) => [b.head, ...b.bullets]));
  return flat.map((l, position) => ({ ...l, position, change: l.change ?? (moved.has(l.id) ? "move" : null) }));
}

// --- l'écran ---------------------------------------------------------------------------------

/** La Gravité la plus haute d'un ensemble d'Objections (null : aucune, ou seulement « Ta demande »). */
export const worstOf = (os: Objection[]): Severity | null => SEVERITIES.find((s) => os.some((o) => o.severity === s)) ?? null;

/**
 * Le bac d'une Objection : une Correction à décider (`decide`), une Correction qui ajoute un mot
 * que rien ne prouve (`confirm` : « Je confirme » ou rien), ou pas de Correction possible (`none` :
 * écartée par les règles d'honnêteté, ou visant tout le CV).
 */
export type Tray = "decide" | "confirm" | "none";
export const TRAYS: readonly Tray[] = ["decide", "confirm", "none"];
export function trayOf(o: Objection): Tray {
  if (!o.correction || !o.line) return "none";
  return needsConfirm(o) ? "confirm" : "decide";
}

/**
 * Les Conflits : sur une même Ligne, des Corrections de Juges DIFFÉRENTS qui ne peuvent pas entrer
 * ensemble (`clash`) — l'ATS veut un mot, le Manager le retire. La Demande de la personne n'est
 * jamais en conflit (c'est sa parole). Clé : la Ligne ; valeur : ses Corrections en jeu, dans
 * l'ordre reçu. C'est la personne qui tranche (`settle`).
 */
export function conflictsOf(objections: Objection[]): Map<string, Objection[]> {
  const out = new Map<string, Objection[]>();
  const judged = objections.filter((o) => o.line && o.correction && !o.judges.includes("request"));
  for (const o of judged) {
    const rivals = judged.filter(
      (x) => x !== o && x.line === o.line && clash(gestureOf(o), gestureOf(x)) && !x.judges.some((j) => o.judges.includes(j)),
    );
    if (rivals.length === 0) continue;
    const members = out.get(o.line!) ?? [];
    if (!members.includes(o)) members.push(o);
    out.set(o.line!, members);
  }
  for (const [line, members] of out) out.set(line, judged.filter((o) => members.includes(o)));
  return out;
}

/** Ce qu'un Juge dit du CV : sa phrase (`said`), la plus grave de ses Objections, et combien restent à décider. */
export interface Verdict {
  judge: Judge;
  /** Le verdict dans ses mots (« Passe, mais de justesse sur les mots-clés. ») ; null : celui de la Gravité. */
  said: string | null;
  worst: Severity | null;
  /** Toutes ses Objections ; celles à décider pas encore décidées ; celles déjà décidées. */
  total: number;
  open: number;
  decided: number;
}
export function verdictsOf(a: Pick<Adaptation, "objections" | "requestCorrections" | "decisions"> & Partial<Pick<Adaptation, "verdicts">>): Verdict[] {
  const all = [...a.objections, ...a.requestCorrections];
  const judges: Judge[] = [...JUDGES, ...(a.requestCorrections.length ? (["request"] as const) : [])];
  return judges.map((judge) => {
    const mine = all.filter((o) => o.judges.includes(judge));
    // La Gravité que CE Juge a dite (une Objection fondue porte la plus haute des trois).
    const own = mine.map((o) => o.reasons.find((r) => r.judge === judge)?.severity ?? o.severity);
    const worst = SEVERITIES.find((s) => own.includes(s)) ?? null;
    const decidable = mine.filter((o) => trayOf(o) !== "none");
    const decided = decidable.filter((o) => isDecided(o, a.decisions[o.id])).length;
    return { judge, said: a.verdicts?.[judge] ?? null, worst, total: mine.length, open: decidable.length - decided, decided };
  });
}

/** Une étape de l'ordre de bataille, avec son Objection (une étape qui n'en cite aucune est ignorée). */
export interface BattleShown {
  objection: Objection;
  scope: BattleScope | null;
  why: string;
  decided: boolean;
}
export function battleOf(a: Pick<Adaptation, "objections" | "requestCorrections" | "decisions" | "battle">): BattleShown[] {
  const all = [...a.objections, ...a.requestCorrections];
  return a.battle.flatMap((b) => {
    const objection = all.find((o) => o.id === b.id);
    return objection ? [{ objection, scope: b.scope, why: b.why, decided: isDecided(objection, a.decisions[objection.id]) }] : [];
  });
}

/** Les Cibles en une ligne : « Stage SWE ou quant · C++ · Jane Street, Optiver ». */
export function targetsSummary(t: Targets): string {
  return [t.headline.trim(), t.keywords.slice(0, 4).join(", "), t.companies.slice(0, 5).map((c) => c.company).join(", ")].filter(Boolean).join(" · ");
}

/** Une Ligne du CV de base telle que le Crible appliqué la laisse (RPC `cv_base_apply`). */
export interface PlannedLine {
  id: string;
  position: number;
  text: string;
  removed: boolean;
}

/**
 * La Version du Crible à appliquer au CV de base : chaque Ligne lue par le Crible, à sa nouvelle
 * place avec son nouveau texte, et celles qui sortent (retirées, jamais supprimées) à leur place
 * d'avant. Calculée comme l'aperçu (`adaptedVersion`), à partir des seules Décisions. Les places
 * restent celles du CV : les Lignes gardées reprennent, dans l'ordre de la Version, les places
 * d'origine que les Lignes retirées n'occupent pas — une Ligne qui ne bouge pas garde la sienne,
 * et deux Lignes n'ont jamais la même.
 */
export function basePlan(a: Pick<Adaptation, "base" | "objections" | "requestCorrections" | "decisions" | "manual">): PlannedLine[] {
  const version = adaptedVersion(a.base, effectiveCorrections(a));
  const kept = new Set(version.map((l) => l.id));
  const out = a.base.filter((l) => !kept.has(l.id));
  const places = a.base.filter((l) => kept.has(l.id)).map((l) => l.position).sort((x, y) => x - y);
  return [
    ...version.map((l, i) => ({ id: l.id, position: places[i] ?? l.position, text: l.text, removed: false })),
    ...out.map((l) => ({ id: l.id, position: l.position, text: l.text, removed: true })),
  ];
}

/** Les Lignes que l'application du Crible change vraiment (texte, place, ou retirée). */
export function changedLines(a: Pick<Adaptation, "base" | "objections" | "requestCorrections" | "decisions" | "manual">): PlannedLine[] {
  const before = new Map(a.base.map((l) => [l.id, l]));
  return basePlan(a).filter((p) => {
    const b = before.get(p.id);
    return !b || p.removed || p.text !== b.text || p.position !== b.position;
  });
}

/** Ce que dit le retour à l'avant (RPC `cv_base_revert`) : les Lignes reprises, et celles gardées parce que la personne les a changées depuis. */
export function revertMessage(restored: number, kept: number): string {
  const s = (n: number) => (n > 1 ? "s" : "");
  if (!restored && !kept) return "Ton CV est revenu à l'avant.";
  if (!restored) return kept > 1 ? `Rien à reprendre : les ${kept} lignes que tu as changées depuis sont gardées.` : "Rien à reprendre : la ligne que tu as changée depuis est gardée.";
  const back = `Ton CV est revenu à l'avant : ${restored} ligne${s(restored)} reprise${s(restored)}`;
  return kept ? `${back} ; ${kept} que tu as changée${s(kept)} depuis ${kept > 1 ? "sont gardées" : "est gardée"}.` : `${back}.`;
}

/** Où en est la personne : les Corrections décidées (gardées, modifiées, écartées) sur celles à décider. */
export function progressOf(a: Pick<Adaptation, "objections" | "requestCorrections" | "decisions">): { decided: number; total: number } {
  const open = [...a.objections, ...a.requestCorrections].filter((o) => trayOf(o) !== "none");
  return { decided: open.filter((o) => isDecided(o, a.decisions[o.id])).length, total: open.length };
}

/** Pour l'aperçu : les Objections qui visent chaque Ligne. */
export function objectionsByLine(all: Objection[]): Map<string, Objection[]> {
  const out = new Map<string, Objection[]>();
  for (const o of all) if (o.line) out.set(o.line, [...(out.get(o.line) ?? []), o]);
  return out;
}

/** Le repère d'une Ligne dans l'aperçu : ses Objections, la plus grave, ce qui reste à décider, un Conflit. */
export interface LineMark {
  count: number;
  worst: Severity | null;
  open: number;
  conflict: boolean;
}
export function lineMarks(all: Objection[], decisions: Decisions, conflicts: Map<string, Objection[]>): Map<string, LineMark> {
  const out = new Map<string, LineMark>();
  for (const [line, os] of objectionsByLine(all)) {
    const open = os.filter((o) => trayOf(o) !== "none" && !isDecided(o, decisions[o.id])).length;
    out.set(line, { count: os.length, worst: worstOf(os), open, conflict: conflicts.has(line) });
  }
  return out;
}

/** Une rangée du panneau : une Objection, ou un Conflit (ses Corrections réunies, à trancher ensemble). */
export interface PanelItem {
  key: string;
  line: string | null;
  members: Objection[];
  conflict: boolean;
}
export function panelItems(all: Objection[], conflicts: Map<string, Objection[]>): PanelItem[] {
  const out: PanelItem[] = [];
  const seen = new Set<string>();
  for (const o of all) {
    if (seen.has(o.id)) continue;
    const group = o.line ? conflicts.get(o.line) : undefined;
    const members = group?.includes(o) ? group : [o];
    members.forEach((m) => seen.add(m.id));
    out.push({ key: members.map((m) => m.id).join("+"), line: o.line, members, conflict: members.length > 1 });
  }
  return out;
}
/** Un Conflit se tranche dans le bac « à décider », même si l'une de ses options demande « Je confirme ». */
export const itemTray = (item: PanelItem): Tray => (item.conflict ? "decide" : trayOf(item.members[0]));
export const isRequest = (item: PanelItem): boolean => item.members[0].judges.includes("request");

/** L'ordre du panneau : par Gravité (Ta demande d'abord) puis ordre du CV, ou l'ordre du CV seul. */
export function sortItems(items: PanelItem[], order: "severity" | "cv", base: BaseLine[]): PanelItem[] {
  const pos = new Map(base.map((l, i) => [l.id, i]));
  const at = (x: PanelItem) => pos.get(x.line ?? "") ?? -1;
  const rank = (x: PanelItem) => {
    if (isRequest(x)) return 0;
    const w = worstOf(x.members);
    return w ? SEVERITIES.indexOf(w) + 1 : SEVERITIES.length + 1;
  };
  return [...items].sort((x, y) => (order === "cv" ? at(x) - at(y) : rank(x) - rank(y) || at(x) - at(y)));
}

/** Un morceau du diff mot à mot : gardé, retiré (barré) ou ajouté. */
export interface DiffPart {
  kind: "same" | "del" | "add";
  text: string;
}

/** Un mot (« C++ », « price-time », « github.com ») ou une ponctuation, avec les espaces qui le suivent. */
const TOKEN = /[\p{L}\p{N}](?:[\p{L}\p{N}+#'’\-]|\.(?=[\p{L}\p{N}]))*\s*|[^\s\p{L}\p{N}]+\s*|\s+/gu;

/**
 * Le diff mot à mot d'une Ligne et de sa Correction (plus longue sous-suite commune ; mots et ponctuation
 * à part, les espaces suivent leur mot). Les lignes d'un CV sont courtes : le calcul en n × m reste petit, borné à 400
 * mots par côté (au-delà : tout l'ancien retiré, tout le nouveau ajouté).
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.match(TOKEN) ?? [];
  const b = after.match(TOKEN) ?? [];
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts.at(-1);
    if (last && last.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  if (a.length > 400 || b.length > 400) {
    if (before) push("del", before);
    if (after) push("add", after);
    return parts;
  }
  const same = (i: number, j: number) => a[i].trimEnd() === b[j].trimEnd();
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) lcs[i][j] = same(i, j) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (same(i, j)) {
      // Même mot : on garde l'espace qui suit s'il y en a un d'un côté (« seconde » puis un retrait).
      push("same", a[i].length > b[j].length ? a[i] : b[j]);
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push("del", a[i++]);
    } else {
      push("add", b[j++]);
    }
  }
  while (i < a.length) push("del", a[i++]);
  while (j < b.length) push("add", b[j++]);
  return parts;
}

/** Part du texte gardé tel quel dans un diff (0 à 1) : sous un tiers, l'ancien et le nouveau se lisent mieux l'un sous l'autre. */
export function sameShare(parts: DiffPart[]): number {
  const sum = (kind: DiffPart["kind"]) => parts.filter((p) => p.kind === kind).reduce((n, p) => n + p.text.length, 0);
  const same = sum("same");
  const longest = Math.max(same + sum("del"), same + sum("add"));
  return longest === 0 ? 1 : same / longest;
}

/** L'empreinte de ce que le PDF montre : la Version adaptée et l'en-tête. */
export function digestOf(version: AdaptedLine[], header: Header): string {
  const text = JSON.stringify([header.name, header.contacts, version.map((l) => [l.kind, l.section, l.parentId, l.text])]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}`;
}
