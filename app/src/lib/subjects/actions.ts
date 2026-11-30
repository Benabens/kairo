"use server";

/**
 * « Mes compétences » — lectures et actions serveur, sous la session du compte (RLS, 224 et 227).
 * Les échecs sont RENDUS, jamais levés. Sans Supabase : la démonstration en mémoire. Aucun
 * contenu au journal. Le cours lui-même s'écrit par `saveCourseAction` (lib/courses/actions).
 */
import { accountId, serverSupabase } from "../server-supabase";
import { tagFromName, tagLabel } from "../questions/tags";
import { COURSE_LABEL_MAX, COURSE_MAX } from "../courses/model";
import * as db from "./db";
import * as demo from "./demo";
import { isSubjectKind, type SubjectKind } from "./model";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_SESSION = "Ta session a expiré : reconnecte-toi.";
const BAD_SUBJECT = "Un sujet se nomme avec des lettres ou des chiffres (40 caractères au plus).";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const EMPTY: db.SubjectsData = { coursesAvailable: false, subjectsAvailable: false, hiddenAvailable: false, courses: [], entries: [], cvLinks: [], cvLines: null };

/** Les cours (avec leur sorte), les ajouts, les lignes liées et Mon CV du compte. */
export async function fetchSubjects(): Promise<db.SubjectsData> {
  const sb = await serverSupabase();
  if (!sb) return demo.demoSubjects();
  try {
    return await db.readSubjects(sb);
  } catch {
    return EMPTY;
  }
}

/** La clé d'un sujet (« Fit & motivation » → behavioral) et son titre (le nom tapé s'il en a un). */
function subjectOf(subject: unknown, label: unknown): { key: string; label: string } | null {
  const tag = tagFromName(typeof subject === "string" ? subject : "");
  if (!tag) return null;
  const typed = (typeof label === "string" ? label.trim() : "").slice(0, COURSE_LABEL_MAX);
  return { key: tag.key, label: typed || tag.label || tagLabel(tag.key) };
}

/** Créer un sujet (son cours vide). Rend sa clé ; déjà là, rien n'est réécrit. */
export async function createSubjectAction(name: string, kind: SubjectKind): Promise<Result<{ key: string; created: boolean }>> {
  const s = subjectOf(name, name);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  if (!isSubjectKind(kind)) return { ok: false, error: "Choisis : une compétence ou un projet." };
  const input = { subject: s.key, label: s.label, kind };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: { key: s.key, ...demo.demoCreateSubject(input) } };
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    return { key: s.key, ...(await db.createSubject(sb, userId, input)) };
  });
}

/** Relier une ligne de Mon CV à un sujet. */
export async function linkLineAction(subject: string, label: string, cvLineId: string): Promise<Result<null>> {
  const s = subjectOf(subject, label);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  if (typeof cvLineId !== "string" || !UUID.test(cvLineId)) return { ok: false, error: "Cette ligne de Mon CV n'existe plus. Recharge la page." };
  const input = { subject: s.key, label: s.label, cvLineId };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoLinkLine(input);
    return { ok: true, value: null };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    await db.linkLine(sb, userId, input);
    return null;
  });
}

/** Retirer le lien entre une ligne de Mon CV et un sujet (la ligne reste dans le CV). */
export async function unlinkLineAction(subject: string, cvLineId: string): Promise<Result<null>> {
  const s = subjectOf(subject, null);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  if (typeof cvLineId !== "string" || !UUID.test(cvLineId)) return { ok: false, error: "Cette ligne de Mon CV n'existe plus. Recharge la page." };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoUnlinkLine(s.key, cvLineId);
    return { ok: true, value: null };
  }
  return settle(async () => {
    if (!(await accountId(sb))) throw new Error(NO_SESSION);
    await db.unlinkLine(sb, s.key, cvLineId);
    return null;
  });
}

/**
 * Enregistrer la note d'un sujet (écrite en place, enregistrée toute seule) : le texte devient son
 * cours, et les ajouts qui y étaient fondus (`folded`) sont effacés, leur texte étant dans le cours.
 */
export async function saveNoteAction(subject: string, label: string, body: string, folded: string[]): Promise<Result<null>> {
  const s = subjectOf(subject, label);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  const text = typeof body === "string" ? body.replace(/\r\n?/g, "\n").trimEnd() : "";
  if (text.length > COURSE_MAX) return { ok: false, error: "La note dépasse 100 000 caractères : découpe-la en deux sujets." };
  const ids = Array.isArray(folded) ? folded.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(0, 5000) : [];
  const input = { subject: s.key, label: s.label, body: text, folded: ids };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoSaveNote(input);
    return { ok: true, value: null };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    await db.saveNote(sb, userId, input);
    return null;
  });
}

/** Renommer un sujet (son titre ; sa clé ne change pas). */
export async function renameSubjectAction(subject: string, label: string): Promise<Result<{ label: string }>> {
  const s = subjectOf(subject, null);
  const name = (typeof label === "string" ? label.trim() : "").slice(0, COURSE_LABEL_MAX);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  if (!name) return { ok: false, error: "Donne-lui un nom." };
  const input = { subject: s.key, label: name };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoRename(input);
    return { ok: true, value: { label: name } };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    await db.renameSubject(sb, userId, input);
    return { label: name };
  });
}

/** Retirer un sujet de la liste, ou l'y remettre (229) ; ses questions et son cours restent. */
export async function setHiddenAction(subject: string, label: string, hidden: boolean): Promise<Result<null>> {
  const s = subjectOf(subject, label);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  const input = { subject: s.key, label: s.label, hidden: hidden === true };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoSetHidden(input);
    return { ok: true, value: null };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    await db.setHidden(sb, userId, input);
    return null;
  });
}

/** Supprimer un sujet : son cours, ses ajouts, ses lignes liées. Ses questions restent. */
export async function deleteSubjectAction(subject: string): Promise<Result<null>> {
  const s = subjectOf(subject, null);
  if (!s) return { ok: false, error: BAD_SUBJECT };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDelete(s.key);
    return { ok: true, value: null };
  }
  return settle(async () => {
    if (!(await accountId(sb))) throw new Error(NO_SESSION);
    await db.deleteSubject(sb, s.key);
    return null;
  });
}
