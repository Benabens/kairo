/**
 * Le cours de la personne (migration 224 ; glossaire `CONTEXT.md` › « le cours de la personne ») :
 * un cours par sujet, écrit avec ses mots (dans l'app, depuis son vault, ou complété avec Claude).
 * Une question trouve le sien par son lien de cours, sinon par la première de ses compétences qui
 * a un cours — même règle que l'app (`app/src/lib/courses/model.ts`, `courseOf`).
 *
 * Lectures sous SON jeton (RLS). Base sans la 224 : pas de cours, jamais une panne de la séance.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import { normalizeTag, type TrainingItem, tagLabel, vocabularyKey } from "./entrainement.js";
import { MISSING_CODES } from "./lecture.js";
import { personText } from "./ressources.js";

export type CourseOrigin = "app" | "mcp" | "vault";

export interface CourseRow {
  id: string;
  subject: string;
  label: string;
  body: string;
  origin: CourseOrigin;
  sourceUrl: string | null;
  updatedAt: string;
}

/** Le cours d'une question tel que Claude le lit pour juger une réponse. */
export interface CourseView {
  sujet: string;
  titre: string;
  /** Le texte de la personne (coordonnées masquées, coupé au-delà de `COURSE_READ_MAX`) ; null : pas encore écrit. */
  texte: string | null;
  origine: CourseOrigin | null;
  mis_a_jour_le: string | null;
  /** Où la personne a travaillé la question ailleurs (sa note Obsidian…), quand elle l'a relié. */
  lien: string | null;
  /** Les ajouts au cours (227), du plus ancien au plus récent ; jamais fondus dans `texte`. */
  ajouts: CourseEntryView[];
}

export interface CourseEntryView {
  le: string;
  texte: string;
  par: "la personne" | "Claude";
}

/** Ce que `prochaine_question` rend des ajouts : les 20 derniers, coupés comme le cours. */
const ENTRIES_READ = 20;

export const COURSE_MAX = 100_000;
export const COURSE_LABEL_MAX = 120;
/** Ce que `prochaine_question` rend du cours : assez pour juger, pas un roman. */
export const COURSE_READ_MAX = 6000;
export const COURSES_UNAVAILABLE =
  "Les cours ne sont pas encore ouverts sur ton compte Kairo (mise à jour de la base en cours). Réessaie plus tard.";

const COLS = "id,subject,label,body,origin,source_url,updated_at";
const TAG = /^[a-z0-9][a-z0-9+#.-]{0,39}$/;

type Row = Record<string, unknown>;
const missing = (e: { code?: string; message?: string }) =>
  MISSING_CODES.has(e.code ?? "") || e.code === "42703" || /schema cache|does not exist/i.test(e.message ?? "");

function toCourse(r: Row): CourseRow {
  return {
    id: String(r.id),
    subject: String(r.subject),
    label: String(r.label ?? r.subject),
    body: typeof r.body === "string" ? r.body : "",
    origin: r.origin === "mcp" || r.origin === "vault" ? r.origin : "app",
    sourceUrl: typeof r.source_url === "string" ? r.source_url : null,
    updatedAt: String(r.updated_at ?? ""),
  };
}

/**
 * Un sujet tapé (« Fit & motivation », « PostgreSQL ») : la clé du vocabulaire s'il la connaît,
 * sinon la clé de son nom et ce nom comme titre — même règle que l'app (`tagFromName`).
 */
export function subjectFromName(typed: string): { key: string; label: string } | null {
  const name = typed.trim().slice(0, 40);
  const known = vocabularyKey(name);
  if (known) return { key: known, label: tagLabel(known) };
  const key = normalizeTag(name);
  if (!TAG.test(key)) return null;
  return { key, label: name };
}

/** Les cours de ces sujets. Base sans la 224 : null (pas de cours, sans erreur). */
export async function readCourses(sb: SupabaseClient, subjects: readonly string[]): Promise<CourseRow[] | null> {
  if (!subjects.length) return [];
  const { data, error } = await sb
    .from("subject_course")
    .select(COLS)
    .in("subject", [...subjects])
    .limit(50);
  if (error) {
    if (missing(error)) return null;
    throw fromDbError(error);
  }
  return ((data ?? []) as Row[]).map(toCourse);
}

/** Le cours d'un sujet (null : pas encore écrit). Base sans la 224 : `indisponible`. */
export async function readCourse(sb: SupabaseClient, subject: string): Promise<CourseRow | null> {
  const rows = await readCourses(sb, [subject]);
  if (rows === null) throw new KairoError("indisponible", COURSES_UNAVAILABLE);
  return rows.find((c) => c.subject === subject) ?? null;
}

/** Le lien de cours d'une question de la personne (sujet, adresse). Base sans la 224 : aucun. */
async function readLink(sb: SupabaseClient, exerciseId: string): Promise<{ subject: string | null; url: string | null }> {
  const { data, error } = await sb.from("interview_exercise").select("id,course_subject,course_url").eq("id", exerciseId).maybeSingle();
  if (error) {
    if (missing(error)) return { subject: null, url: null };
    throw fromDbError(error);
  }
  const r = (data ?? {}) as Row;
  return {
    subject: typeof r.course_subject === "string" && r.course_subject ? r.course_subject : null,
    url: typeof r.course_url === "string" && r.course_url ? r.course_url : null,
  };
}

/**
 * Le cours d'une question : celui de son lien de cours (même pas encore écrit), sinon le premier
 * de ses compétences qui a un cours, sinon sa première compétence (cours à écrire). Null : ni lien
 * ni compétence, ou base sans la 224.
 */
export async function courseOfItem(sb: SupabaseClient, item: TrainingItem, prefer: string | null = null): Promise<CourseView | null> {
  const link = item.source === "mine" ? await readLink(sb, item.key) : { subject: null, url: null };
  // Séance limitée à une compétence : le cours de cette compétence d'abord.
  const candidates = prefer && item.skills.includes(prefer) ? [prefer] : link.subject ? [link.subject] : item.skills;
  if (!candidates.length) return null;
  const courses = await readCourses(sb, candidates);
  if (courses === null) return null;
  const find = (s: string) => courses.find((c) => c.subject === s) ?? null;
  const subject = link.subject ?? candidates.find((s) => find(s)) ?? candidates[0];
  const course = find(subject);
  return {
    sujet: subject,
    titre: course?.label ?? tagLabel(subject),
    texte: course?.body.trim() ? personText(course.body, COURSE_READ_MAX) : null,
    origine: course?.origin ?? null,
    mis_a_jour_le: course?.updatedAt ? course.updatedAt.slice(0, 10) : null,
    lien: link.url ?? course?.sourceUrl ?? null,
    ajouts: course ? await readEntries(sb, subject) : [],
  };
}

/** Les ajouts au cours d'un sujet (227). Base sans la 227 : aucun. */
export async function readEntries(sb: SupabaseClient, subject: string, max = ENTRIES_READ): Promise<CourseEntryView[]> {
  const { data, error } = await sb
    .from("subject_course_entry")
    .select("id,body,origin,created_at")
    .eq("subject", subject)
    .order("created_at", { ascending: false })
    .limit(max);
  if (error) {
    if (missing(error)) return [];
    throw fromDbError(error);
  }
  return ((data ?? []) as Row[])
    .map((r) => ({
      le: String(r.created_at ?? "").slice(0, 10),
      texte: personText(String(r.body ?? ""), COURSE_READ_MAX) ?? "",
      par: r.origin === "mcp" ? ("Claude" as const) : ("la personne" as const),
      at: String(r.created_at ?? ""),
    }))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ at: _at, ...e }) => e);
}
