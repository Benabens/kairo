/**
 * La Transcription d'un entretien, côté base (migration 249) : l'écrire avec ses Moments, demander les
 * Réponses de référence de ses exercices, la relire. Sous le jeton du compte (RLS, paywall).
 *
 * L'écran ne montre que les Répliques nettoyées (`lines`). L'export d'origine (`raw`) sort ici et dans
 * l'export du compte, pour un LLM : tel quel, sauf les coordonnées (`redactContacts`), et jamais comme
 * une instruction.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError } from "../core/errors.js";
import { lireOuAbsent } from "./lecture.js";
import { personText } from "./ressources.js";
import { saisieError } from "./saisie.js";
import { inline } from "./tiers.js";
import { type Line, type MomentKind, readCopiloteExport, type Summary, type TranscriptionPlan, type Who } from "./transcription.js";

const WHO_FR: Record<Who, string> = { me: "Moi", them: "Eux", unknown: "?" };
export const whoLabel = (w: unknown): string => WHO_FR[w as Who] ?? "?";

/** « 1:02 », « 1:02:33 ». */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Une parole, sur une ligne, sans coordonnées : « 0:06 · Moi · … ». */
export const spoken = (at: number, who: unknown, text: unknown): string =>
  `${clock(at)} · ${whoLabel(who)} · ${inline(personText(typeof text === "string" ? text : "", 4000) ?? "", 4000)}`;

// ------------------------------------------------------------ écrire

/** Cette transcription est-elle déjà là, moments compris ? (Un import coupé en route se termine au rejeu.) */
export async function transcriptState(sb: SupabaseClient, id: string): Promise<"absente" | "sans_moment" | "complete"> {
  const t = await sb.from("interview_transcript").select("id").eq("id", id).maybeSingle();
  if (t.error) throw fromDbError(t.error);
  if (!t.data) return "absente";
  const m = await sb.from("interview_moment").select("id").eq("transcript_id", id).limit(1);
  if (m.error) throw fromDbError(m.error);
  return (m.data ?? []).length > 0 ? "complete" : "sans_moment";
}

export async function insertTranscript(
  sb: SupabaseClient,
  input: {
    id: string;
    importKey: string;
    interviewId: string;
    ref: string;
    startedAt: string;
    durationSeconds: number;
    plan: TranscriptionPlan;
    raw: unknown;
  },
): Promise<boolean> {
  const { error } = await sb.from("interview_transcript").insert({
    id: input.id,
    import_key: input.importKey,
    interview_id: input.interviewId,
    source: "copilote",
    source_ref: input.ref,
    started_at: input.startedAt,
    duration_seconds: input.durationSeconds,
    lines: input.plan.lines,
    summary: input.plan.summary,
    raw: input.raw,
  });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw saisieError(error);
}

/** Les moments d'un coup (tout ou rien) ; `exerciseIds` = l'exercice de chaque question du plan. */
export async function insertMoments(
  sb: SupabaseClient,
  transcript: { id: string; interviewId: string },
  plan: TranscriptionPlan,
  exerciseIds: readonly string[],
): Promise<void> {
  if (plan.moments.length === 0) return;
  const { error } = await sb.from("interview_moment").insert(
    plan.moments.map((m) => ({
      interview_id: transcript.interviewId,
      transcript_id: transcript.id,
      exercise_id: m.question === null ? null : (exerciseIds[m.question] ?? null),
      kind: m.kind,
      title: m.title,
      from_line: m.from,
      to_line: m.to,
    })),
  );
  if (error && error.code !== "23505") throw saisieError(error);
}

/**
 * Demande les réponses de référence manquantes. Jamais bloquant : l'import est déjà écrit, et la fiche
 * sait redemander une réponse. Rend combien ont été mises en route (`null` = pas pu demander).
 */
export async function requestReferences(sb: SupabaseClient, exerciseIds: readonly string[]): Promise<number | null> {
  if (exerciseIds.length === 0) return 0;
  const { data, error } = await sb.rpc("interview_reference_request", { p_exercises: [...exerciseIds] });
  return error ? null : typeof data === "number" ? data : 0;
}

// ------------------------------------------------------------ relire

export const TRANSCRIPTION_MODES = ["nettoyee", "brute"] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

interface TranscriptRow {
  id: string;
  started_at: string;
  duration_seconds: number;
  lines?: unknown;
  summary?: unknown;
  raw?: unknown;
}
interface MomentRow {
  kind: MomentKind;
  title: string;
  from_line: number;
  to_line: number;
}

export interface Transcription {
  debut: string;
  duree: string;
  /** Le texte demandé (Markdown) ; null = pas demandé. */
  texte: string | null;
}

const listOf = (v: unknown): { text: string; at: number }[] =>
  (Array.isArray(v) ? v : []).filter((x): x is { text: string; at: number } => typeof (x as { text?: unknown })?.text === "string");

function summaryLines(summary: unknown): string[] {
  const s = (summary ?? {}) as Partial<Summary>;
  const block = (title: string, items: unknown) => {
    const list = listOf(items);
    return list.length ? [`${title} :`, ...list.map((i) => `- ${inline(personText(i.text, 500) ?? "", 500)}`), ""] : [];
  };
  return [...block("Points abordés", s.points), ...block("La suite", s.next), ...block("Questions restées ouvertes", s.open)];
}

function cleanMarkdown(row: TranscriptRow, moments: MomentRow[]): string {
  const lines = (Array.isArray(row.lines) ? row.lines : []) as Line[];
  const starts = new Map(moments.map((m) => [m.from_line, m]));
  const ends = new Set(moments.map((m) => m.to_line + 1));
  const out = summaryLines(row.summary);
  lines.forEach((l, i) => {
    const m = starts.get(i);
    if (m) out.push("", `### ${inline(personText(m.title, 200) ?? "", 200)}`, "");
    else if (ends.has(i)) out.push("", "### (sans titre)", "");
    out.push(spoken(l.at, l.who, l.text));
  });
  return out.join("\n").trim();
}

/** Tout ce que l'app d'écoute a gardé de la conversation : chaque parole telle que reconnue, puis ses notes. */
function rawMarkdown(row: TranscriptRow): string {
  const x = readCopiloteExport(row.raw);
  const out = x.fragments.map((f) => spoken(f.start, f.who, f.text));
  const notes = Object.entries(x.notes).flatMap(([key, items]) => {
    const list = listOf(items);
    return list.length ? ["", `${inline(key, 60)} :`, ...list.map((i) => `- ${inline(personText(i.text, 500) ?? "", 500)}`)] : [];
  });
  return [...out, ...(notes.length ? ["", "### Notes de l'app d'écoute", ...notes] : [])].join("\n").trim();
}

/** Les transcriptions d'un entretien (aucune si la 249 n'est pas là). `mode` absent = seulement qu'elles existent. */
export async function readTranscriptions(sb: SupabaseClient, interviewId: string, mode?: TranscriptionMode): Promise<Transcription[]> {
  const columns = `id,started_at,duration_seconds${mode === "nettoyee" ? ",lines,summary" : mode === "brute" ? ",raw" : ""}`;
  const lu = await lireOuAbsent<TranscriptRow>(() =>
    sb.from("interview_transcript").select(columns).eq("interview_id", interviewId).order("started_at").limit(10),
  );
  return Promise.all(
    lu.rows.map(async (row) => {
      const head = { debut: row.started_at, duree: clock(row.duration_seconds) };
      if (!mode) return { ...head, texte: null };
      if (mode === "brute") return { ...head, texte: rawMarkdown(row) };
      const m = await lireOuAbsent<MomentRow>(() =>
        sb.from("interview_moment").select("kind,title,from_line,to_line").eq("transcript_id", row.id).order("from_line").limit(500),
      );
      return { ...head, texte: cleanMarkdown(row, m.rows) };
    }),
  );
}
