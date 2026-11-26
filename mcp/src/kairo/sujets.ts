/**
 * Mes compétences (227 ; glossaire `CONTEXT.md` › « Sujet », « Ajout au cours ») : les sujets de la
 * personne (compétences et projets), leurs ajouts datés et leurs questions. Lectures et écritures
 * sous SON jeton (RLS). Base sans la 227 : `indisponible` pour ce qu'elle ajoute.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import { normalizeTag, tagLabel, vocabularyKey } from "./entrainement.js";
import { MISSING_CODES } from "./lecture.js";

export type SubjectKind = "skill" | "project";
export const KIND_ARG = { competence: "skill", projet: "project" } as const satisfies Record<string, SubjectKind>;
export const KIND_LABEL: Record<SubjectKind, "competence" | "projet"> = { skill: "competence", project: "projet" };

export const ENTRY_MAX = 20_000;
export const SUBJECTS_UNAVAILABLE =
  "Mes compétences n'est pas encore ouvert sur ton compte Kairo (mise à jour de la base en cours). Réessaie plus tard.";

const TAG = /^[a-z0-9][a-z0-9+#.-]{0,39}$/;
type Row = Record<string, unknown>;

export const missingSchema = (e: { code?: string; message?: string }) =>
  MISSING_CODES.has(e.code ?? "") || e.code === "42703" || e.code === "PGRST204" || /schema cache|does not exist/i.test(e.message ?? "");

export interface SubjectCourse {
  id: string;
  subject: string;
  label: string;
  body: string;
  kind: SubjectKind;
  updatedAt: string;
}

/** Les sujets écrits du compte (clé, titre, sorte). Base sans la 224 : `indisponible`. */
export async function readSubjectCourses(sb: SupabaseClient): Promise<SubjectCourse[]> {
  const read = (cols: string) => sb.from("subject_course").select(cols).order("subject").limit(500);
  let r = await read("id,subject,label,body,kind,updated_at");
  // Base sans la 227 : pas encore de sorte, tout est compétence.
  if (r.error && (r.error.code === "42703" || r.error.code === "PGRST204")) {
    r = await read("id,subject,label,body,updated_at");
  }
  if (r.error) {
    if (missingSchema(r.error)) throw new KairoError("indisponible", SUBJECTS_UNAVAILABLE);
    throw fromDbError(r.error);
  }
  return ((r.data ?? []) as unknown as Row[]).map((c) => ({
    id: String(c.id),
    subject: String(c.subject),
    label: String(c.label ?? c.subject),
    body: typeof c.body === "string" ? c.body : "",
    kind: c.kind === "project" ? "project" : "skill",
    updatedAt: String(c.updated_at ?? ""),
  }));
}

/**
 * Un sujet nommé par la personne (« RAG », « Fit & motivation », « Kairo ») : un de ses sujets écrits
 * (clé ou titre), sinon le vocabulaire, sinon la clé de ce nom et ce nom comme titre.
 */
export function resolveSubject(
  typed: string,
  courses: readonly SubjectCourse[],
): { key: string; label: string; course: SubjectCourse | null } | null {
  const name = typed.trim().slice(0, 120);
  const n = normalizeTag(name);
  const known = vocabularyKey(name);
  const mine = courses.find((c) => c.subject === (known ?? n) || normalizeTag(c.label) === n) ?? null;
  if (mine) return { key: mine.subject, label: mine.label, course: mine };
  if (known) return { key: known, label: tagLabel(known), course: null };
  if (!TAG.test(n)) return null;
  return { key: n, label: name.slice(0, 120), course: null };
}

/** Le titre gardé sur une compétence posée sur une question : null pour le vocabulaire (celui de Kairo). */
export const tagLabelFor = (key: string, label: string): string | null =>
  vocabularyKey(key) === key ? null : label.trim().slice(0, 40) || null;

export interface TagRow {
  id: string;
  exercise_id: string;
  tag: string;
  label: string | null;
  mode: "added" | "removed";
}

/** Les compétences posées sur ces questions. */
export async function readTagsOf(sb: SupabaseClient, exerciseIds: readonly string[]): Promise<TagRow[]> {
  if (!exerciseIds.length) return [];
  const { data, error } = await sb
    .from("interview_tag")
    .select("id,exercise_id,tag,label,mode")
    .in("exercise_id", [...exerciseIds]);
  if (error) {
    if (missingSchema(error)) throw new KairoError("indisponible", SUBJECTS_UNAVAILABLE);
    throw fromDbError(error);
  }
  return ((data ?? []) as Row[]).map((t) => ({
    id: String(t.id),
    exercise_id: String(t.exercise_id),
    tag: String(t.tag),
    label: typeof t.label === "string" ? t.label : null,
    mode: t.mode === "removed" ? "removed" : "added",
  }));
}
