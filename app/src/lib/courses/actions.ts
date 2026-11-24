"use server";

/**
 * Le cours de la personne — actions serveur, sous la session du compte (RLS, 224). Les échecs
 * sont RENDUS, jamais levés. Sans Supabase : la démonstration en mémoire. Aucun contenu au journal.
 */
import { accountId, serverSupabase } from "../server-supabase";
import * as demo from "../questions/demo";
import { tagFromName, tagLabel } from "../questions/tags";
import * as db from "./db";
import { COURSE_LABEL_MAX, COURSE_MAX, type Course } from "./model";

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

/**
 * Écrire le cours d'un sujet. `subject` : la clé (ou le nom tapé, « Fit & motivation ») ;
 * `label` : son titre, gardé tel quel s'il est donné.
 */
export async function saveCourseAction(subject: string, label: string, body: string): Promise<Result<Course>> {
  const tag = tagFromName(typeof subject === "string" ? subject : "");
  if (!tag) return { ok: false, error: BAD_SUBJECT };
  const text = typeof body === "string" ? body.replace(/\r\n?/g, "\n").trimEnd() : "";
  if (text.length > COURSE_MAX) return { ok: false, error: "Le cours dépasse 100 000 caractères : découpe-le en deux sujets." };
  const title = (typeof label === "string" ? label.trim() : "").slice(0, COURSE_LABEL_MAX) || tag.label || tagLabel(tag.key);
  const input = { subject: tag.key, label: title, body: text };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoSaveCourse(input) };
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    return db.saveCourse(sb, userId, input);
  });
}

/** Relier une question au cours d'un sujet (null : retirer le lien). */
export async function linkCourseAction(exerciseId: string, subject: string | null): Promise<Result<{ subject: string | null; label: string | null }>> {
  if (typeof exerciseId !== "string" || !UUID.test(exerciseId)) return { ok: false, error: "Cette question n'existe plus. Recharge la page." };
  let key: string | null = null;
  let label: string | null = null;
  if (subject !== null) {
    const tag = tagFromName(typeof subject === "string" ? subject : "");
    if (!tag) return { ok: false, error: BAD_SUBJECT };
    key = tag.key;
    label = tag.label;
  }
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoLinkCourse(exerciseId, key);
    return { ok: true, value: { subject: key, label } };
  }
  return settle(async () => {
    await db.linkCourse(sb, exerciseId, key);
    return { subject: key, label };
  });
}
