/**
 * « Mes compétences » en base (224, 227), sous la session du compte : la RLS ne rend et
 * n'accepte que ses lignes. Sans la 227 (colonne `kind` ou tables absentes), la page tourne : tout
 * est une compétence, pas d'ajouts ni de lignes liées ; sans la 224, pas de cours. Jamais une
 * panne de l'écran. Aucun contenu au journal.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { COURSE_COLS, COURSES_UNAVAILABLE, toCourse } from "../courses/db";
import { isSubjectKind, type CourseEntry, type CvLineRef, type CvLink, type SubjectCourse, type SubjectKind } from "./model";

export const ENTRIES_UNAVAILABLE = "Les ajouts au cours ne sont pas encore disponibles. Réessaie plus tard.";
export const LINKS_UNAVAILABLE = "Relier une ligne de Mon CV n'est pas encore disponible. Réessaie plus tard.";
export const PROJECTS_UNAVAILABLE = "Les projets ne sont pas encore disponibles : crée-le comme compétence, ou réessaie plus tard.";
const WRITE_FAILED = "L'enregistrement n'a pas abouti. Réessaie.";

type Row = Record<string, unknown>;
type DbError = { code?: string; message: string };

/** Table, colonne ou relation absente : la migration n'est pas encore appliquée. */
export const isMissing = (e: { code?: string }) =>
  e.code === "PGRST205" || e.code === "PGRST204" || e.code === "42P01" || e.code === "42703";

export interface SubjectsData {
  /** La 224 est-elle là (les cours) ? */
  coursesAvailable: boolean;
  /** La 227 est-elle là (sortes, ajouts, lignes liées) ? */
  subjectsAvailable: boolean;
  courses: SubjectCourse[];
  entries: CourseEntry[];
  cvLinks: CvLink[];
  /** Mon CV (165) : null quand il n'est pas encore disponible. */
  cvLines: CvLineRef[] | null;
}

export function toSubjectCourse(r: Row): SubjectCourse {
  return { ...toCourse(r), kind: isSubjectKind(r.kind) ? r.kind : "skill" };
}

export function toEntry(r: Row): CourseEntry {
  return {
    id: String(r.id),
    subject: String(r.subject),
    body: typeof r.body === "string" ? r.body : "",
    origin: r.origin === "mcp" ? "mcp" : "app",
    createdAt: String(r.created_at ?? ""),
  };
}

const ENTRY_COLS = "id,subject,body,origin,created_at";
const CV_COLS = "id,section,parent_id,text,retired_at";

async function readCourses(sb: SupabaseClient): Promise<{ courses: SubjectCourse[]; available: boolean; kinds: boolean }> {
  const full = await sb.from("subject_course").select(`${COURSE_COLS},kind`).order("subject").limit(500);
  if (!full.error) return { courses: ((full.data ?? []) as Row[]).map(toSubjectCourse), available: true, kinds: true };
  if (!isMissing(full.error)) throw new Error(COURSES_UNAVAILABLE);
  // Sans la 227 : les cours de la 224, tous des compétences.
  const plain = await sb.from("subject_course").select(COURSE_COLS).order("subject").limit(500);
  if (!plain.error) return { courses: ((plain.data ?? []) as Row[]).map(toSubjectCourse), available: true, kinds: false };
  if (isMissing(plain.error)) return { courses: [], available: false, kinds: false };
  throw new Error(COURSES_UNAVAILABLE);
}

async function readOptional<T>(query: PromiseLike<{ data: unknown; error: DbError | null }>, map: (r: Row) => T): Promise<T[] | null> {
  const { data, error } = await query;
  if (error) {
    if (isMissing(error)) return null;
    throw new Error(COURSES_UNAVAILABLE);
  }
  return ((data ?? []) as Row[]).map(map);
}

export async function readSubjects(sb: SupabaseClient): Promise<SubjectsData> {
  const [courses, entries, links, cv] = await Promise.all([
    readCourses(sb),
    readOptional(sb.from("subject_course_entry").select(ENTRY_COLS).order("created_at").limit(5000), toEntry),
    readOptional(sb.from("subject_cv_line").select("subject,cv_line_id").limit(2000), (r) => ({ subject: String(r.subject), cvLineId: String(r.cv_line_id) })),
    readOptional(sb.from("cv_line").select(CV_COLS).order("position").order("created_at").limit(300), (r) => ({
      id: String(r.id),
      text: typeof r.text === "string" ? r.text : "",
      section: typeof r.section === "string" ? r.section : null,
      parentId: typeof r.parent_id === "string" ? r.parent_id : null,
      retired: typeof r.retired_at === "string",
    })),
  ]);
  const subjectsAvailable = courses.kinds && entries !== null && links !== null;
  return {
    coursesAvailable: courses.available,
    subjectsAvailable,
    courses: courses.courses,
    entries: entries ?? [],
    cvLinks: links ?? [],
    cvLines: cv,
  };
}

function failure(error: DbError, unavailable: string): Error {
  if (isMissing(error)) return new Error(unavailable);
  if (/subject_course_cap/.test(error.message)) return new Error("500 sujets au plus : regroupe des sujets proches.");
  if (/subject_course_entry_cap/.test(error.message)) return new Error("5 000 ajouts au plus : regroupe-les dans ton cours.");
  if (/subject_cv_line_cap/.test(error.message)) return new Error("2 000 lignes liées au plus.");
  if (/subject_cv_line_line_fkey/.test(error.message)) return new Error("Cette ligne de Mon CV n'existe plus. Recharge la page.");
  if (error.code === "23514") return new Error("Le texte est trop long ou le sujet n'a pas la forme attendue.");
  console.warn("[kairo/competences] écriture refusée :", error.code ?? "sans code");
  return new Error(WRITE_FAILED);
}

/**
 * Créer un sujet : son cours, vide. Déjà là : rien n'est réécrit (ni son texte, ni sa sorte).
 * Rend `created: false` quand il existait.
 */
export async function createSubject(
  sb: SupabaseClient,
  userId: string,
  input: { subject: string; label: string; kind: SubjectKind },
): Promise<{ created: boolean }> {
  const row = { user_id: userId, subject: input.subject, label: input.label, body: "", origin: "app", kind: input.kind };
  const first = await sb.from("subject_course").upsert(row, { onConflict: "user_id,subject", ignoreDuplicates: true }).select("subject");
  if (!first.error) return { created: (first.data ?? []).length > 0 };
  if (!isMissing(first.error)) throw failure(first.error, COURSES_UNAVAILABLE);
  // Sans la 227 : une compétence s'écrit sans sa sorte ; un projet attend la migration.
  if (input.kind === "project") throw new Error(PROJECTS_UNAVAILABLE);
  const plain = { user_id: row.user_id, subject: row.subject, label: row.label, body: row.body, origin: row.origin };
  const second = await sb.from("subject_course").upsert(plain, { onConflict: "user_id,subject", ignoreDuplicates: true }).select("subject");
  if (second.error) throw failure(second.error, COURSES_UNAVAILABLE);
  return { created: (second.data ?? []).length > 0 };
}

/** Le cours du sujet doit exister avant un ajout ou une ligne liée (clé étrangère) : le créer vide au besoin. */
async function ensureCourse(sb: SupabaseClient, userId: string, subject: string, label: string, unavailable: string): Promise<void> {
  const { error } = await sb
    .from("subject_course")
    .upsert({ user_id: userId, subject, label, body: "", origin: "app" }, { onConflict: "user_id,subject", ignoreDuplicates: true });
  if (error) throw failure(error, unavailable);
}

export async function addEntry(sb: SupabaseClient, userId: string, input: { subject: string; label: string; body: string }): Promise<CourseEntry> {
  await ensureCourse(sb, userId, input.subject, input.label, ENTRIES_UNAVAILABLE);
  const { data, error } = await sb
    .from("subject_course_entry")
    .insert({ user_id: userId, subject: input.subject, body: input.body, origin: "app" })
    .select(ENTRY_COLS)
    .single();
  if (error) throw failure(error, ENTRIES_UNAVAILABLE);
  return toEntry(data as Row);
}

export async function linkLine(sb: SupabaseClient, userId: string, input: { subject: string; label: string; cvLineId: string }): Promise<void> {
  await ensureCourse(sb, userId, input.subject, input.label, LINKS_UNAVAILABLE);
  const { error } = await sb.from("subject_cv_line").insert({ user_id: userId, subject: input.subject, cv_line_id: input.cvLineId });
  // Déjà reliée (23505) : c'est ce qu'on voulait.
  if (error && error.code !== "23505") throw failure(error, LINKS_UNAVAILABLE);
}

export async function unlinkLine(sb: SupabaseClient, subject: string, cvLineId: string): Promise<void> {
  const { error } = await sb.from("subject_cv_line").delete().eq("subject", subject).eq("cv_line_id", cvLineId);
  if (error) throw failure(error, LINKS_UNAVAILABLE);
}
