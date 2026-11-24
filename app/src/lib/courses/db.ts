/**
 * Les cours en base (224), sous la session du compte : la RLS ne rend et n'accepte que ses lignes.
 * Sans la 224 : « pas encore disponible », jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Course, CourseOrigin } from "./model";

export const COURSES_UNAVAILABLE = "Les cours ne sont pas encore disponibles. Réessaie plus tard.";
const WRITE_FAILED = "L'enregistrement du cours n'a pas abouti. Réessaie.";

type Row = Record<string, unknown>;
export const COURSE_COLS = "subject,label,body,origin,source_url,updated_at";

const isMissing = (e: { code?: string }) => e.code === "PGRST205" || e.code === "42P01" || e.code === "42703" || e.code === "PGRST204";

export function toCourse(r: Row): Course {
  const origin = r.origin === "mcp" || r.origin === "vault" ? (r.origin as CourseOrigin) : "app";
  return {
    subject: String(r.subject),
    label: String(r.label ?? r.subject),
    body: typeof r.body === "string" ? r.body : "",
    origin,
    sourceUrl: typeof r.source_url === "string" ? r.source_url : null,
    updatedAt: String(r.updated_at ?? ""),
  };
}

export async function readCourses(sb: SupabaseClient): Promise<{ available: boolean; courses: Course[] }> {
  const { data, error } = await sb.from("subject_course").select(COURSE_COLS).order("subject").limit(500);
  if (error) {
    if (isMissing(error)) return { available: false, courses: [] };
    throw new Error(COURSES_UNAVAILABLE);
  }
  return { available: true, courses: ((data ?? []) as Row[]).map(toCourse) };
}

function failure(error: { code?: string; message: string }): Error {
  if (isMissing(error)) return new Error(COURSES_UNAVAILABLE);
  if (/subject_course_cap/.test(error.message)) return new Error("500 cours au plus : regroupe des sujets proches.");
  if (error.code === "23514") return new Error("Le cours est trop long (100 000 caractères au plus) ou son sujet n'a pas la forme attendue.");
  console.warn("[kairo/cours] écriture refusée :", error.code ?? "sans code");
  return new Error(WRITE_FAILED);
}

/** Écrire le cours d'un sujet (le créer s'il manque). Écrit dans l'app : `origin = app`. */
export async function saveCourse(sb: SupabaseClient, userId: string, input: { subject: string; label: string; body: string }): Promise<Course> {
  const { data, error } = await sb
    .from("subject_course")
    .upsert({ user_id: userId, subject: input.subject, label: input.label, body: input.body, origin: "app" }, { onConflict: "user_id,subject" })
    .select(COURSE_COLS)
    .single();
  if (error) throw failure(error);
  return toCourse(data as Row);
}

/** Le sujet du lien de cours d'une question (null : le lien est retiré, la question reprend le cours d'une compétence). */
export async function linkCourse(sb: SupabaseClient, exerciseId: string, subject: string | null): Promise<void> {
  const { error } = await sb.from("interview_exercise").update({ course_subject: subject }).eq("id", exerciseId);
  if (error) throw failure(error);
}
