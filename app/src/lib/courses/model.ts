/**
 * Le cours de la personne (migration 224 ; CONTEXT.md › « le cours de la personne »), pur. Un
 * cours par sujet ; une question trouve le sien par son lien de cours, sinon par ses compétences.
 */
import { tagLabel } from "../questions/tags";

export type CourseOrigin = "app" | "mcp" | "vault";

export interface Course {
  subject: string;
  label: string;
  body: string;
  origin: CourseOrigin;
  /** La note d'où vient le texte (Obsidian), quand il vient du vault. */
  sourceUrl: string | null;
  updatedAt: string;
}

export const COURSE_MAX = 100_000;
export const COURSE_LABEL_MAX = 120;

/** Le cours d'une question tel que « Mon cours » le montre. */
export interface CourseOfQuestion {
  subject: string;
  label: string;
  course: Course | null;
  /** L'endroit exact où la personne a travaillé la question ailleurs (une note, une page). */
  url: string | null;
  /** `link` : posé sur la question ; `skill` : trouvé par une de ses compétences. */
  via: "link" | "skill";
}

export interface CourseHolder {
  courseSubject?: string | null;
  courseUrl?: string | null;
  tags: readonly { key: string; label: string }[];
}

/**
 * Le cours d'une question : celui de son lien de cours (même s'il n'est pas encore écrit), sinon
 * le premier de ses compétences qui a un cours, sinon sa première compétence (cours à écrire).
 * Null : ni lien ni compétence — « Mon cours » demande alors de nommer le sujet.
 */
export function courseOf(q: CourseHolder, courses: readonly Course[]): CourseOfQuestion | null {
  const find = (s: string) => courses.find((c) => c.subject === s) ?? null;
  if (q.courseSubject) {
    const course = find(q.courseSubject);
    const tag = q.tags.find((t) => t.key === q.courseSubject);
    return { subject: q.courseSubject, label: course?.label ?? tag?.label ?? tagLabel(q.courseSubject), course, url: q.courseUrl ?? null, via: "link" };
  }
  const withCourse = q.tags.find((t) => find(t.key));
  const tag = withCourse ?? q.tags[0];
  if (!tag) return null;
  const course = find(tag.key);
  return { subject: tag.key, label: course?.label ?? tag.label, course, url: q.courseUrl ?? null, via: "skill" };
}

/** Le lien vers l'endroit d'origine, nommé selon son application. */
export function sourceLabel(url: string): string {
  return url.startsWith("obsidian://") ? "Ouvrir dans Obsidian" : "Ouvrir la page";
}
