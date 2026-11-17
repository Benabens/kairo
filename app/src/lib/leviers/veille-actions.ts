"use server";

/**
 * Leviers › Veille compétences — actions serveur. La personne écrit le résumé et les compétences
 * que le post cite ; rien n'est déduit, rien n'appelle un modèle. Les échecs sont RENDUS.
 */
import { prose } from "../interviews/input";
import { serverSupabase } from "../server-supabase";
import { trainingDay } from "../training/items";
import { cleanSkills, type SkillPost } from "./veille";
import * as db from "./veille-db";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// Démonstration sans base : les fiches tenues en mémoire du serveur de développement (partagées entre routes).
const shared = globalThis as { __kairoVeilleDemo?: SkillPost[] };
const demo = (shared.__kairoVeilleDemo ??= []);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchVeille(): Promise<db.VeilleRead> {
  const sb = await serverSupabase();
  if (!sb) return { available: true, posts: [...demo].sort((a, b) => b.savedOn.localeCompare(a.savedOn)) };
  try {
    return await db.readPosts(sb);
  } catch {
    return { available: false };
  }
}

/** L'adresse d'un post sans ce qui ne sert qu'au suivi (utm_, trk…) ni l'ancre. Null : pas une adresse https. */
function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|rcm|trk|trackingId|lipi)/i.test(k)) u.searchParams.delete(k);
    return u.toString().slice(0, 2000);
  } catch {
    return null;
  }
}

export interface PostDraft {
  summary: string;
  skills: string;
  author: string;
  url: string;
  postedOn: string;
}

function parse(d: PostDraft): db.PostInput | string {
  const summary = prose(d.summary, 600)?.replace(/\s+/g, " ");
  if (!summary || summary.length < 10) return "Résume le post en une ou deux phrases (10 caractères au moins).";
  const skills = cleanSkills(String(d.skills ?? "").split(/[,;\n]/));
  if (!skills.length) return "Note au moins une compétence ou un outil que le post cite.";
  const url = String(d.url ?? "").trim();
  const sourceUrl = url ? cleanUrl(url) : null;
  if (url && !sourceUrl) return "Le lien doit être une adresse https (copie-la depuis le post).";
  const postedOn = String(d.postedOn ?? "").trim();
  if (postedOn && !DAY.test(postedOn)) return "La date du post se note AAAA-MM-JJ.";
  const today = trainingDay();
  if (postedOn && postedOn > today) return "La date du post ne peut pas être dans le futur.";
  return { summary, skills, author: prose(d.author, 200), sourceUrl, postedOn: postedOn || null, savedOn: today };
}

export async function addPostAction(draft: PostDraft): Promise<Result<SkillPost>> {
  const input = parse(draft ?? ({} as PostDraft));
  if (typeof input === "string") return { ok: false, error: input };
  const sb = await serverSupabase();
  if (!sb) {
    if (input.sourceUrl && demo.some((p) => p.sourceUrl === input.sourceUrl)) return { ok: false, error: "Ce post est déjà dans ta veille (même adresse)." };
    const post: SkillPost = { id: crypto.randomUUID(), ...input, origin: "app" };
    demo.unshift(post);
    return { ok: true, value: post };
  }
  return settle(() => db.insertPost(sb, input));
}

export async function deletePostAction(id: string): Promise<Result<null>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: "Cette fiche n'existe plus. Recharge la page." };
  const sb = await serverSupabase();
  if (!sb) {
    const i = demo.findIndex((p) => p.id === id);
    if (i >= 0) demo.splice(i, 1);
    return { ok: true, value: null };
  }
  return settle(async () => {
    await db.deletePost(sb, id);
    return null;
  });
}

/** Annuler un retrait : la fiche revient telle qu'elle était (même identifiant, même jour). */
export async function restorePostAction(post: SkillPost): Promise<Result<SkillPost>> {
  if (!post || typeof post.id !== "string" || !UUID.test(post.id)) return { ok: false, error: "Cette fiche ne peut pas revenir." };
  const input = parse({ summary: post.summary, skills: post.skills.join(","), author: post.author ?? "", url: post.sourceUrl ?? "", postedOn: post.postedOn ?? "" });
  if (typeof input === "string") return { ok: false, error: input };
  const sb = await serverSupabase();
  if (!sb) {
    if (!demo.some((p) => p.id === post.id)) demo.push(post);
    return { ok: true, value: post };
  }
  return settle(() => db.insertPost(sb, { ...input, savedOn: DAY.test(post.savedOn) ? post.savedOn : input.savedOn, origin: post.origin }, post.id));
}
