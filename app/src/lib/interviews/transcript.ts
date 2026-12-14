/**
 * La Transcription d'un entretien et les Réponses de référence (migration 249) telles que la fiche
 * les montre — pur. Vocabulaire : CONTEXT.md › Entretien. L'export d'origine (`raw`) n'arrive jamais
 * jusqu'ici : il est gardé pour les LLM (MCP) et l'export du compte.
 */

export type Who = "me" | "them" | "unknown";
export const WHO_LABELS: Record<Who, string | null> = { me: "Moi", them: "Eux", unknown: null };

export const MOMENT_KINDS = ["question", "pitch", "exchange", "close"] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

/** Une Réplique nettoyée ; `at` = secondes depuis le début. */
export interface Line {
  at: number;
  who: Who;
  text: string;
}

/** Un Moment : les Répliques `from` à `to` (rangs à partir de 0, compris). */
export interface Moment {
  id: string;
  kind: MomentKind;
  title: string;
  from: number;
  to: number;
  exerciseId: string | null;
}

export interface SummaryItem {
  text: string;
  at: number | null;
}

export interface Summary {
  points: SummaryItem[];
  next: SummaryItem[];
  open: SummaryItem[];
}

export interface Transcript {
  id: string;
  startedAt: string;
  durationSeconds: number;
  lines: Line[];
  summary: Summary;
  moments: Moment[];
}

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : null);

const toItems = (v: unknown): SummaryItem[] =>
  rows(v).flatMap((r) => (str(r.text)?.trim() ? [{ text: String(r.text).trim(), at: int(r.at) }] : []));

/** Une ligne de `interview_transcript` et ses moments. */
export function toTranscript(r: Row): Transcript {
  const summary = isRow(r.summary) ? r.summary : {};
  return {
    id: String(r.id),
    startedAt: str(r.started_at) ?? "",
    durationSeconds: int(r.duration_seconds) ?? 0,
    lines: rows(r.lines).flatMap((l): Line[] =>
      str(l.text)?.trim()
        ? [{ at: int(l.at) ?? 0, who: l.who === "me" || l.who === "them" ? l.who : "unknown", text: String(l.text).trim() }]
        : [],
    ),
    summary: { points: toItems(summary.points), next: toItems(summary.next), open: toItems(summary.open) },
    moments: rows(r.interview_moment)
      .map((m) => ({
        id: String(m.id),
        kind: (MOMENT_KINDS as readonly unknown[]).includes(m.kind) ? (m.kind as MomentKind) : "exchange",
        title: str(m.title) ?? "",
        from: int(m.from_line) ?? 0,
        to: int(m.to_line) ?? 0,
        exerciseId: str(m.exercise_id),
      }))
      .sort((a, b) => a.from - b.from),
  };
}

/** Un tour de parole : les Répliques qui se suivent d'une même voix. */
export interface Turn {
  who: Who;
  at: number;
  lines: { index: number; text: string }[];
}

/** Ce que la colonne de droite montre sous un Moment (sans titre pour ce qui précède le premier). */
export interface Section {
  moment: Moment | null;
  at: number;
  turns: Turn[];
}

function turns(lines: readonly Line[], from: number, end: number): Turn[] {
  const out: Turn[] = [];
  for (let i = from; i < end; i++) {
    const line = lines[i];
    const last = out.at(-1);
    if (last && last.who === line.who) last.lines.push({ index: i, text: line.text });
    else out.push({ who: line.who, at: line.at, lines: [{ index: i, text: line.text }] });
  }
  return out;
}

/** Toute la transcription, un Moment après l'autre : une Réplique entre deux Moments suit le premier. */
export function sections(t: Pick<Transcript, "lines" | "moments">): Section[] {
  const starts = t.moments.filter((m) => m.from < t.lines.length);
  const out: Section[] = [];
  const add = (moment: Moment | null, from: number, end: number) => {
    if (end > from) out.push({ moment, at: t.lines[from].at, turns: turns(t.lines, from, end) });
  };
  add(null, 0, starts[0]?.from ?? t.lines.length);
  starts.forEach((m, i) => add(m, m.from, starts[i + 1]?.from ?? t.lines.length));
  return out;
}

/** Tous les enregistrements d'un entretien, à la suite. */
export function joinTranscripts(all: readonly Transcript[]): Pick<Transcript, "lines" | "moments"> {
  const lines: Line[] = [];
  const moments: Moment[] = [];
  for (const t of all) {
    const base = lines.length;
    moments.push(...t.moments.map((m) => ({ ...m, from: m.from + base, to: m.to + base })));
    lines.push(...t.lines);
  }
  return { lines, moments };
}

/** Au-delà, un paragraphe s'arrête à la prochaine fin de phrase. */
const PARAGRAPH_CHARS = 380;

/** Une prise de parole en paragraphes lisibles, sans couper une phrase. */
export function paragraphs(lines: Turn["lines"]): Turn["lines"][] {
  const out: Turn["lines"][] = [[]];
  let size = 0;
  for (const line of lines) {
    const last = out[out.length - 1];
    if (size > PARAGRAPH_CHARS && /[.?!…]["»)]?$/.test(last.at(-1)?.text ?? "")) {
      out.push([line]);
      size = line.text.length;
    } else {
      last.push(line);
      size += line.text.length;
    }
  }
  return out;
}

/* ------------------------------- Recherche ------------------------------- */

export interface Hit {
  line: number;
  start: number;
  end: number;
}

/** Deux lettres au moins : en dessous, tout ressort. */
export const SEARCH_MIN = 2;

/** Sans casse ni accent, apostrophes droites ; `at[i]` = la place d'origine du caractère i. */
function fold(text: string): { text: string; at: number[] } {
  let out = "";
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    const plain = ch.replace(/[’ʼ]/g, "'").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (const unit of plain.split("")) {
      out += unit;
      at.push(i);
    }
    i += ch.length;
  }
  at.push(i);
  return { text: out, at };
}

/** Toutes les places où `query` est dit, dans l'ordre. */
export function searchTranscript(lines: readonly Line[], query: string): Hit[] {
  const needle = fold(query.trim()).text;
  if (needle.length < SEARCH_MIN) return [];
  return lines.flatMap((l, line) => {
    const hay = fold(l.text);
    const hits: Hit[] = [];
    for (let k = hay.text.indexOf(needle); k >= 0; k = hay.text.indexOf(needle, k + needle.length)) {
      hits.push({ line, start: hay.at[k], end: hay.at[k + needle.length] });
    }
    return hits;
  });
}

/** Le texte d'une Réplique découpé autour de ses résultats (`hit` = leur rang dans `hits`). */
export function textParts(text: string, hits: readonly Hit[]): { text: string; hit: number | null }[] {
  const out: { text: string; hit: number | null }[] = [];
  let from = 0;
  hits.forEach((h, i) => {
    if (h.start > from) out.push({ text: text.slice(from, h.start), hit: null });
    out.push({ text: text.slice(h.start, h.end), hit: i });
    from = h.end;
  });
  if (from < text.length || out.length === 0) out.push({ text: text.slice(from), hit: null });
  return out;
}

/* -------------------------- Réponse de référence -------------------------- */

export type ReferenceStatus = "queued" | "ready" | "failed";

/** La Réponse de référence d'un exercice ; `body` reste lisible pendant qu'elle se refait. */
export interface Reference {
  exerciseId: string;
  status: ReferenceStatus;
  body: string | null;
  error: string | null;
  retryAt: string | null;
  requestedAt: string;
}

export function toReference(r: Row): Reference {
  return {
    exerciseId: String(r.exercise_id),
    status: r.status === "ready" || r.status === "failed" ? r.status : "queued",
    body: str(r.body),
    error: str(r.error),
    retryAt: str(r.retry_at),
    requestedAt: str(r.requested_at) ?? "",
  };
}

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });
const day = (iso: string): string => DAY.format(new Date(iso)).replace(/^1 /, "1er ");

/** Ce qu'un échec veut dire pour la personne, et si réessayer maintenant sert à quelque chose. */
export function referenceNotice(r: Reference): { text: string; retry: boolean } | null {
  if (r.status !== "failed") return null;
  switch (r.error) {
    case "quota": {
      const back = r.retryAt && !Number.isNaN(Date.parse(r.retryAt)) ? ` Elles reviennent le ${day(r.retryAt)}.` : "";
      return { text: `Tu as utilisé toutes tes réponses du mois.${back}`, retry: false };
    }
    case "cap":
      return { text: "Kairo a atteint sa limite pour le moment. Réessaie plus tard.", retry: true };
    case "closed":
      return { text: "Les réponses sont en pause pour le moment. Réessaie plus tard.", retry: true };
    case "paywall":
      return { text: "Les réponses sont réservées aux comptes abonnés.", retry: false };
    default:
      return { text: "La réponse n'a pas pu être écrite.", retry: true };
  }
}

/** Ce qui a été dit, lu à part de la fiche : seule la page d'un entretien en a besoin. */
export interface Spoken {
  transcripts: Transcript[];
  references: Reference[];
  /** Les Réponses de référence existent dans cette base (249 appliquée). */
  canAsk: boolean;
  /** Une lecture a échoué : l'écran le dit au lieu de faire croire qu'il n'y a rien. */
  failed: boolean;
}

export const NOTHING_SPOKEN: Spoken = { transcripts: [], references: [], canAsk: false, failed: false };
