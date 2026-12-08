"use server";

/**
 * Leviers › Veille compétences — actions serveur. La personne écrit le résumé et les compétences
 * que le post cite ; rien n'est déduit, rien n'appelle un modèle. Les échecs sont RENDUS.
 * Une cible (222) se crée surtout depuis un assistant (MCP `ajouter_veille`) ; ici, on la lit,
 * on coche ses projets, on corrige son rôle et ses notes, on retire sa capture.
 */
import { prose } from "../interviews/input";
import { accountId, serverSupabase } from "../server-supabase";
import { trainingDay } from "../training/items";
import type { DemandOffers } from "./demand";
import { readDemandOffers } from "./demand-db";
import { cleanPriority, cleanProjects, cleanSkills, cleanSourceUrl, cleanSources, MAX_NOTES, MAX_ROLE, type SkillPost } from "./veille";
import * as db from "./veille-db";
import { demoDemandOffers, demoVeille } from "./veille-demo";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// Démonstration sans base : les fiches tenues en mémoire du serveur de développement (partagées entre routes).
const shared = globalThis as { __kairoVeilleDemo?: SkillPost[] };
const demo = (shared.__kairoVeilleDemo ??= demoVeille());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const GONE = "Cette fiche n'existe plus. Recharge la page.";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchVeille(): Promise<db.VeilleRead> {
  const sb = await serverSupabase();
  if (!sb) return { available: true, posts: [...demo].sort((a, b) => b.savedOn.localeCompare(a.savedOn)), images: {}, targets: true };
  try {
    return await db.readPosts(sb, await accountId(sb));
  } catch {
    return { available: false };
  }
}

export interface PostDraft {
  summary: string;
  skills: string;
  author: string;
  url: string;
  postedOn: string;
}

const EMPTY_TARGET = { role: null, priority: {}, projects: [], sources: [], notes: null, imagePath: null } satisfies Partial<SkillPost>;

function parse(d: PostDraft): db.PostInput | string {
  const summary = prose(d.summary, 600)?.replace(/\s+/g, " ");
  if (!summary || summary.length < 10) return "Résume le post en une ou deux phrases (10 caractères au moins).";
  const skills = cleanSkills(String(d.skills ?? "").split(/[,;\n]/));
  if (!skills.length) return "Note au moins une compétence ou un outil que le post cite.";
  const url = String(d.url ?? "").trim();
  const sourceUrl = url ? cleanSourceUrl(url) : null;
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
    const post: SkillPost = { id: crypto.randomUUID(), ...input, origin: "app", ...EMPTY_TARGET };
    demo.unshift(post);
    return { ok: true, value: post };
  }
  return settle(() => db.insertPost(sb, input));
}

/** Ce que l'app modifie d'une fiche : le rôle, les notes, les projets (cocher, ajouter, retirer). */
export interface PostEdit {
  role?: string;
  notes?: string;
  projects?: { title: string; detail?: string | null; done: boolean }[];
}

export async function editPostAction(id: string, edit: PostEdit): Promise<Result<SkillPost>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: GONE };
  const patch: db.PostPatch = {};
  if (edit?.role !== undefined) patch.role = prose(edit.role, MAX_ROLE)?.replace(/\s+/g, " ") ?? null;
  if (edit?.notes !== undefined) {
    if (String(edit.notes ?? "").length > MAX_NOTES) return { ok: false, error: `Tes notes tiennent en ${MAX_NOTES} caractères.` };
    patch.notes = prose(edit.notes, MAX_NOTES);
  }
  if (edit?.projects !== undefined) {
    if (!Array.isArray(edit.projects)) return { ok: false, error: "Les projets n'ont pas la forme attendue." };
    patch.projects = cleanProjects(edit.projects);
  }
  const sb = await serverSupabase();
  if (!sb) {
    const i = demo.findIndex((p) => p.id === id);
    if (i < 0) return { ok: false, error: GONE };
    demo[i] = { ...demo[i], ...(patch as Partial<SkillPost>) };
    return { ok: true, value: demo[i] };
  }
  return settle(() => db.updatePost(sb, id, patch));
}

export async function clearImageAction(id: string): Promise<Result<SkillPost>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: GONE };
  const sb = await serverSupabase();
  if (!sb) {
    const i = demo.findIndex((p) => p.id === id);
    if (i < 0) return { ok: false, error: GONE };
    demo[i] = { ...demo[i], imagePath: null };
    return { ok: true, value: demo[i] };
  }
  return settle(() => db.clearImage(sb, id));
}

export async function deletePostAction(id: string): Promise<Result<null>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: GONE };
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

/** Annuler un retrait : la fiche revient telle qu'elle était (même identifiant, même jour, même cible). */
export async function restorePostAction(post: SkillPost): Promise<Result<SkillPost>> {
  if (!post || typeof post.id !== "string" || !UUID.test(post.id)) return { ok: false, error: "Cette fiche ne peut pas revenir." };
  const input = parse({ summary: post.summary, skills: post.skills.join(","), author: post.author ?? "", url: post.sourceUrl ?? "", postedOn: post.postedOn ?? "" });
  if (typeof input === "string") return { ok: false, error: input };
  const sb = await serverSupabase();
  if (!sb) {
    if (!demo.some((p) => p.id === post.id)) demo.push(post);
    return { ok: true, value: post };
  }
  return settle(async () => {
    const back = await db.insertPost(
      sb,
      {
        ...input,
        savedOn: DAY.test(post.savedOn) ? post.savedOn : input.savedOn,
        origin: post.origin,
        role: prose(post.role, MAX_ROLE),
        priority: cleanPriority(input.skills, post.priority),
        projects: cleanProjects(Array.isArray(post.projects) ? post.projects : []),
        sources: cleanSources(Array.isArray(post.sources) ? post.sources : []),
        notes: prose(post.notes, MAX_NOTES),
      },
      post.id,
    );
    const me = await accountId(sb);
    if (post.imagePath && me && post.imagePath.startsWith(`${me}/`)) await db.restoreImage(sb, post.id, post.imagePath);
    return { ...back, imagePath: post.imagePath };
  });
}

/** Offres d'une compétence dépliées depuis la fiche : les plus récentes, pas plus. */
const DEMAND_OFFERS = 20;
const SKILL_KEY = /^[a-z0-9][a-z0-9+#.-]{0,39}$/; // = `job_skill_key_check` (242)

/**
 * Les Offres du rôle qui citent une compétence (toutes si `skill` est null), lues au clic sur la
 * fiche (242). Rien à lire (fonction absente, accès coupé) : une erreur dite, pas une liste vide.
 */
export async function demandOffersAction(role: string, skill: string | null): Promise<Result<DemandOffers>> {
  const r = String(role ?? "").trim();
  if (!r || r.length > MAX_ROLE) return { ok: false, error: "Rôle illisible. Recharge la page." };
  if (skill !== null && !SKILL_KEY.test(String(skill))) return { ok: false, error: "Compétence inconnue. Recharge la page." };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demoDemandOffers(skill) };
  const read = await readDemandOffers(sb, r, skill, DEMAND_OFFERS).catch(() => null);
  return read ? { ok: true, value: read } : { ok: false, error: "Les offres ne se lisent pas pour l'instant. Réessaie plus tard." };
}
