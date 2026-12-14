/**
 * La Transcription d'un entretien (CONTEXT.md › Entretien) : lire l'export d'une app d'écoute
 * (Copilote), nettoyer ce qui a été dit, et le découper en questions posées. Module PUR : ni base ni
 * réseau — `importer_transcription` écrit ce plan, par le même chemin que `ajouter_exercices` et
 * `ajouter_reponse`.
 *
 * Deux règles :
 * - rien n'est réécrit : le nettoyage ENLÈVE (hésitations, mots bégayés, ponctuation orpheline,
 *   phrase reconnue deux fois, « mm-hmm »), il n'ajoute ni ne corrige un mot. L'export d'origine est
 *   gardé entier à côté ;
 * - les réponses que l'app d'écoute a soufflées pendant l'appel ne sont lues nulle part ici : elles
 *   ne deviennent ni une réponse de la personne, ni une réponse de référence.
 */
import { KairoError } from "../core/errors.js";

export type Who = "me" | "them" | "unknown";
export type MomentKind = "question" | "pitch" | "exchange" | "close";

/** Un fragment de reconnaissance vocale, numéroté à partir de 1 (l'ordre de l'export). */
export interface Fragment {
  n: number;
  start: number;
  end: number;
  who: Who;
  text: string;
}

/** Une Réplique nettoyée, telle que la fiche la montre. `at` : secondes depuis le début. */
export interface Line {
  at: number;
  who: Who;
  text: string;
}

export interface SummaryItem {
  text: string;
  /** Où la transcription le dit (secondes depuis le début). */
  at: number;
}
export interface Summary {
  points: SummaryItem[];
  next: SummaryItem[];
  open: SummaryItem[];
}

export interface CopiloteExport {
  ref: string;
  startedAt: string;
  durationSeconds: number;
  fragments: Fragment[];
  notes: Record<string, unknown>;
}

const invalid = (message: string) => new KairoError("entree_invalide", message);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Secondes entre 1970 et 2001 : l'horloge d'Apple (`started`) compte depuis le 1er janvier 2001. */
const APPLE_EPOCH_S = 978307200;
export const MAX_FRAGMENTS = 20000;

const SPEAKERS: Record<string, Who> = { moi: "me", me: "me", eux: "them", them: "them" };

/** L'export Copilote (`copilote_record`, ou l'enregistrement seul) → ses fragments ; sinon un refus clair. */
export function readCopiloteExport(raw: unknown): CopiloteExport {
  const record = isRecord(raw) && isRecord(raw.copilote_record) ? raw.copilote_record : raw;
  if (!isRecord(record) || !Array.isArray(record.transcript)) {
    throw invalid("Ce fichier n'est pas un export Copilote : il n'y a pas de transcription dedans.");
  }
  const started = Number(record.started);
  if (!str(record.id) || !Number.isFinite(started) || started <= 0) {
    throw invalid("Cet export Copilote n'a pas d'identifiant ou d'heure de début.");
  }
  if (record.transcript.length > MAX_FRAGMENTS) throw invalid("Cette transcription est trop longue pour être importée d'un coup.");
  const fragments: Fragment[] = [];
  for (const [i, f] of record.transcript.entries()) {
    if (!isRecord(f)) continue;
    const start = Number(f.start);
    const end = Number(f.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) continue;
    fragments.push({
      n: i + 1,
      start,
      end: Math.max(start, end),
      who: SPEAKERS[str(f.speaker).trim().toLowerCase()] ?? "unknown",
      text: str(f.text).replace(/\s+/g, " ").trim(),
    });
  }
  if (fragments.length === 0) throw invalid("Cet export ne contient aucune parole.");
  const last = fragments.reduce((m, f) => Math.max(m, f.end), 0);
  const duration = Number(record.duration);
  return {
    ref: str(record.id).slice(0, 160),
    startedAt: new Date((started + APPLE_EPOCH_S) * 1000).toISOString(),
    durationSeconds: Math.round(Number.isFinite(duration) && duration > 0 ? duration : last),
    fragments,
    notes: isRecord(record.notes) ? record.notes : {},
  };
}

// ------------------------------------------------------------------ nettoyage

const FILLER = /(?<![\p{L}\p{N}'’-])(?:u+h+m*|u+m+|erm+|euh+|heu+|hu+m+|h+m+|m{2,}|mhm|mm-hmm|uh-huh)(?![\p{L}\p{N}'’-])[,.…]*/giu;
const STUTTER = /(?<![\p{L}\p{N}'’])([\p{L}'’]+(?: [\p{L}'’]+)?)(?:[,\s]+\1(?![\p{L}\p{N}'’]))+/giu;

/** Ce que la coupe précédente laisse derrière sa virgule : « , you, can you… », « , of.. he's… ». */
const RESIDUE = /^(?:you|of|in|if|we|can|to|it|as|and|or|a|the|i|de|le|la|les|et|en|on|je|tu|il)\s*[,.…]+(?=\s|$)/iu;

/** Le texte d'un fragment sans ses scories. Aucun mot de fond ajouté, remplacé ni corrigé. */
export function cleanText(text: string): string {
  let s = text.replace(/\s+/g, " ").trim();
  if (/^[,.…\s]*,/.test(s)) s = s.replace(/^[,.…\s]+/, "").replace(RESIDUE, "");
  s = s
    .replace(/,\s*\.+(?:\s*,)?/g, " ")
    .replace(/\.{2,}/g, "…")
    .replace(FILLER, " ")
    .replace(/\s+/g, " ")
    .trim();
  s = s.replace(STUTTER, "$1");
  return s
    .replace(/\s+([,.…?!;:])/g, "$1")
    .replace(/,(?:\s*,)+/g, ",")
    .replace(/([.?!…]),+/g, "$1")
    .replace(/^[\s,.…;:]+/, "")
    .replace(/[\s,;:]+$/, "")
    .trim();
}

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .match(/[\p{L}\p{N}']+/gu) ?? [];

/** Ce qu'on dit pour montrer qu'on écoute. */
const BACKCHANNEL = new Set("yeah yep yes ok okay ah oh oui ouais right sure alright d'accord voila mhm".split(" "));
const ASSENT = new Set("yeah yep yes ok okay oui ouais sure right d'accord".split(" "));
/** Un mot-outil resté seul : le bout d'une phrase coupée ailleurs. */
const ORPHAN = new Set("to in on of at and or but so the a an is it like of for with i de la le les et ou un une en que je il".split(" "));

/** Le même locuteur, la même phrase, reconnue deux fois : elle repart en arrière et dit les mêmes mots. */
function saidTwice(f: Fragment, words_: string[], kept: { f: Fragment; words: string[] }[]): boolean {
  const before = kept.filter((k) => k.f.who === f.who && k.f.end - f.start >= 1 && k.f.start <= f.end);
  if (before.length === 0 || words_.length < 2) return false;
  const heard = new Set(before.flatMap((k) => k.words));
  return words_.filter((w) => heard.has(w)).length / words_.length >= 0.4;
}

/** Les fragments qui portent quelque chose, texte nettoyé (leur numéro d'origine ne change pas). */
export function cleanFragments(fragments: readonly Fragment[]): Fragment[] {
  const kept: { f: Fragment; words: string[] }[] = [];
  for (const raw of fragments) {
    const f = { ...raw, text: cleanText(raw.text) };
    const said = words(f.text);
    if (said.length === 0) continue;
    if (said.length === 1 && ORPHAN.has(said[0] ?? "")) continue;
    if (said.every((w) => BACKCHANNEL.has(w))) {
      const before = kept.at(-1)?.f;
      const answers = before && before.who !== f.who && before.text.endsWith("?") && said.some((w) => ASSENT.has(w));
      if (!answers) continue;
    }
    if (saidTwice(f, said, kept)) continue;
    kept.push({ f, words: said });
  }
  return kept.map((k) => k.f);
}

// ------------------------------------------------------------------ découpage

/** Une plage de fragments, bornes comprises. */
export interface Range {
  de: number;
  a: number;
}
export interface Cut {
  questions: { titre: string; sujet?: string; passages: Range[]; enonce?: number[] }[];
  moments: (Range & { genre: Exclude<MomentKind, "question">; titre: string })[];
  /** Fragments sans intérêt ou mal reconnus, que le client laisse de côté. */
  ecarter?: number[];
  /** Mots déformés par la reconnaissance vocale, rétablis. */
  corriger?: Correction[];
}
/** Dans la parole `numero`, ce qui a été entendu et ce qui a été dit (vide : mots à retirer). */
export interface Correction {
  numero: number;
  entendu: string;
  dit: string;
}

export interface PlannedQuestion {
  title: string;
  format: string;
  statement: string;
  answer: string | null;
}
export interface PlannedMoment {
  kind: MomentKind;
  title: string;
  from: number;
  to: number;
  /** Rang dans `questions`, pour une question posée. */
  question: number | null;
}
export interface TranscriptionPlan {
  lines: Line[];
  moments: PlannedMoment[];
  questions: PlannedQuestion[];
  summary: Summary;
  /** Points du compte rendu jetés : la transcription ne les dit pas. */
  summaryDropped: number;
}

/** Deux fragments du même locuteur font une seule réplique s'ils se suivent de près. */
const TURN_GAP_S = 8;
const TURN_MAX_CHARS = 480;

const capital = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

function turns(fragments: readonly Fragment[]): Line[] {
  const out: (Line & { end: number })[] = [];
  for (const f of [...fragments].sort((a, b) => a.start - b.start || a.n - b.n)) {
    const last = out.at(-1);
    if (last && last.who === f.who && f.start - last.end <= TURN_GAP_S && last.text.length + f.text.length < TURN_MAX_CHARS) {
      last.text = `${last.text} ${f.text}`;
      last.end = Math.max(last.end, f.end);
    } else out.push({ at: Math.floor(f.start), who: f.who, text: f.text, end: f.end });
  }
  return out.map(({ at, who, text }) => ({ at, who, text: capital(text) }));
}

interface Segment extends Range {
  kind: MomentKind;
  title: string;
  question: number | null;
}

/** Les plages du découpage, vérifiées et dans l'ordre. */
function segmentsOf(x: CopiloteExport, cut: Cut): Segment[] {
  const total = x.fragments.at(-1)?.n ?? 0;
  const all: Segment[] = [
    ...cut.questions.flatMap((q, i) => q.passages.map((p) => ({ ...p, kind: "question" as const, title: q.titre, question: i }))),
    ...cut.moments.map((m) => ({ de: m.de, a: m.a, kind: m.genre, title: m.titre, question: null })),
  ];
  for (const s of all) {
    if (s.de > s.a) throw invalid(`« ${s.title} » : le passage ${s.de} → ${s.a} est à l'envers.`);
    if (s.de < 1 || s.a > total) throw invalid(`« ${s.title} » : le passage ${s.de} → ${s.a} sort de la transcription (1 → ${total}).`);
  }
  all.sort((a, b) => a.de - b.de);
  for (const [i, s] of all.entries()) {
    const before = all[i - 1];
    if (before && s.de <= before.a) throw invalid(`« ${before.title} » et « ${s.title} » se chevauchent (${s.de} → ${before.a}).`);
  }
  return all;
}

/** « AI models » pour « A » : un mot déformé peut en cacher deux ou trois, pas une phrase. */
const WORDS_MORE = 2;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Où `heard` apparaît dans `text` en mots entiers ; -1 sinon. */
function indexOfWords(text: string, heard: string): number {
  for (let i = text.indexOf(heard); i >= 0; i = text.indexOf(heard, i + 1)) {
    const cutsBefore = WORD_CHAR.test(heard.charAt(0)) && WORD_CHAR.test(text.charAt(i - 1));
    const cutsAfter = WORD_CHAR.test(heard.charAt(heard.length - 1)) && WORD_CHAR.test(text.charAt(i + heard.length));
    if (!cutsBefore && !cutsAfter) return i;
  }
  return -1;
}

/** Les mots rétablis à leur place : seulement ce qui a été entendu, sans rien ajouter à ce qui a été dit. */
function corrected(fragments: readonly Fragment[], corrections: readonly Correction[]): Fragment[] {
  const byNumber = new Map(fragments.map((f) => [f.n, { ...f }]));
  for (const { numero, entendu, dit } of corrections) {
    const f = byNumber.get(numero);
    if (!f) throw invalid(`La parole ${numero} n'est pas dans la transcription nettoyée : rien à y rétablir.`);
    const at = indexOfWords(f.text, entendu);
    if (at < 0 || !entendu) throw invalid(`La parole ${numero} ne contient pas « ${entendu} ».`);
    if (words(dit).length > words(entendu).length + WORDS_MORE) {
      throw invalid(`Parole ${numero} : « ${dit} » ajoute des mots à « ${entendu} ». On rétablit un mot déformé, on n'écrit rien.`);
    }
    f.text = f.text.slice(0, at) + dit + f.text.slice(at + entendu.length);
  }
  const tidy = (t: string) =>
    t
      .replace(/\s+/g, " ")
      .replace(/\s+([,.…?!;:])/g, "$1")
      .replace(/^[\s,.…;:]+/, "")
      .trim();
  return [...byNumber.values()].map((f) => ({ ...f, text: tidy(f.text) })).filter((f) => f.text);
}

export function planTranscription(x: CopiloteExport, cut: Cut): TranscriptionPlan {
  const segments = segmentsOf(x, cut);
  const out = new Set(cut.ecarter ?? []);
  const kept = corrected(cleanFragments(x.fragments), cut.corriger ?? []).filter((f) => !out.has(f.n));
  const within = (r: Range) => kept.filter((f) => f.n >= r.de && f.n <= r.a);

  const lines: Line[] = [];
  const moments: PlannedMoment[] = [];
  const answers: string[][] = cut.questions.map(() => []);
  let next = 1;
  const last = x.fragments.at(-1)?.n ?? 0;
  for (const s of segments) {
    if (s.de > next) lines.push(...turns(within({ de: next, a: s.de - 1 })));
    next = s.a + 1;
    const said = turns(within(s));
    if (said.length === 0) continue;
    moments.push({ kind: s.kind, title: s.title, from: lines.length, to: lines.length + said.length - 1, question: s.question });
    lines.push(...said);
    if (s.question !== null) answers[s.question]?.push(...said.filter((l) => l.who === "me").map((l) => l.text));
  }
  if (next <= last) lines.push(...turns(within({ de: next, a: last })));
  if (lines.length === 0) throw invalid("Il ne reste aucune parole une fois la transcription nettoyée.");

  const questions = cut.questions.map((q, i): PlannedQuestion => {
    const passages = [...q.passages].sort((a, b) => a.de - b.de);
    const stray = (q.enonce ?? []).find((n) => !passages.some((p) => n >= p.de && n <= p.a));
    if (stray !== undefined) throw invalid(`« ${q.titre} » : le fragment ${stray} (énoncé) n'est pas dans ses passages.`);
    const asked = passages.map((p) => {
      const said = within(p);
      const chosen = said.filter((f) => q.enonce?.includes(f.n));
      const fallback = said.find((f) => f.who === "them");
      return (chosen.length ? chosen : fallback ? [fallback] : []).map((f) => f.text).join(" ");
    });
    if (!asked[0]) throw invalid(`« ${q.titre} » : le passage ne contient aucune parole de l'intervieweur.`);
    return {
      title: q.titre,
      format: q.sujet ? `Question orale · ${q.sujet}` : "Question orale",
      statement: asked
        .filter(Boolean)
        .map((t, k) => `${k === 0 ? "" : "Puis : "}« ${capital(t)} »`)
        .join("\n\n"),
      answer: answers[i]?.length ? (answers[i] ?? []).join("\n\n") : null,
    };
  });
  return { lines, moments, questions, ...summaryOf(x) };
}

// ------------------------------------------------------------------ compte rendu

/**
 * Les notes de l'app d'écoute, réduites à ce que la transcription dit : un point dont l'extrait n'y
 * est pas retrouvé est jeté. « À faire » et « la suite » disent la même chose : un même extrait une fois.
 */
function summaryOf(x: CopiloteExport): { summary: Summary; summaryDropped: number } {
  const heard: { word: string; at: number }[] = x.fragments.flatMap((f) =>
    words(f.text).map((word) => ({ word, at: Math.floor(f.start) })),
  );
  const text = ` ${heard.map((h) => h.word).join(" ")} `;
  const find = (evidence: string): number | null => {
    const said = words(evidence);
    if (said.length < 2) return null;
    const i = text.indexOf(` ${said.join(" ")} `);
    if (i < 0) return null;
    return heard[text.slice(0, i + 1).split(" ").length - 2]?.at ?? null;
  };
  let summaryDropped = 0;
  const read = (key: string, seen = new Set<string>()): SummaryItem[] => {
    const out: SummaryItem[] = [];
    for (const item of Array.isArray(x.notes[key]) ? (x.notes[key] as unknown[]) : []) {
      if (!isRecord(item) || !str(item.text).trim()) continue;
      const proof = words(str(item.evidence)).join(" ");
      const at = find(str(item.evidence));
      if (at === null) summaryDropped += 1;
      else if (!seen.has(proof)) out.push({ text: str(item.text).trim().slice(0, 500), at });
      seen.add(proof);
    }
    return out.slice(0, 30);
  };
  const shared = new Set<string>();
  const points = read("keyPoints");
  const next = [...read("actions", shared), ...read("nextSteps", shared)];
  return { summary: { points, next, open: read("openQuestions") }, summaryDropped };
}
