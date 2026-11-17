/**
 * Leviers › Veille compétences — lectures et écritures de l'app sous la session du compte
 * (`skill_post`, migrations 221-222 : RLS + paywall). Sans la 221 : « pas encore disponible » ;
 * sans la 222 : les fiches se lisent comme avant, sans rien de la cible.
 *
 * Captures (222) : le MCP en ligne n'a aucun droit sur Storage ; il inscrit le chemin sur la fiche
 * et dépose les octets dans `skill_post_image_inbox`, et c'est ICI, à la lecture de la page, sous
 * la session du compte, qu'ils sont rangés dans le bucket privé puis effacés de la base. Les
 * captures que plus aucune fiche ne vise (fiche retirée par le MCP, capture remplacée) sont
 * retirées au même moment.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUBSCRIPTION_REQUIRED } from "../paywall";
import { cleanPriority, cleanProjects, cleanSources, type SkillPost, type TargetProject, type TargetSource } from "./veille";

export const VEILLE_UNAVAILABLE = "La veille compétences n'est pas encore disponible. Réessaie plus tard.";
export const IMAGE_BUCKET = "skill-post-images";
/** Une URL signée vit le temps d'une visite de la page. */
const IMAGE_LINK_SECONDS = 60 * 60;
const COLS_221 = "id,summary,skills,author,source_url,posted_on,saved_on,origin";
const COLS = `${COLS_221},role,skill_priority,projects,sources,notes,image_path`;
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
type Mime = keyof typeof EXT;

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const missingTable = (code?: string) => code === "PGRST205" || code === "42P01";
/** Colonne inconnue (222 pas encore appliquée). */
const missingColumn = (code?: string) => code === "42703" || code === "PGRST204";

function toPost(r: Row): SkillPost {
  const skills = Array.isArray(r.skills) ? r.skills.filter((s): s is string => typeof s === "string") : [];
  return {
    id: String(r.id),
    summary: String(r.summary ?? ""),
    skills,
    author: str(r.author),
    sourceUrl: str(r.source_url),
    postedOn: str(r.posted_on)?.slice(0, 10) ?? null,
    savedOn: String(r.saved_on ?? "").slice(0, 10),
    origin: r.origin === "mcp" || r.origin === "vault" ? r.origin : "app",
    role: str(r.role),
    priority: cleanPriority(skills, r.skill_priority && typeof r.skill_priority === "object" ? (r.skill_priority as Row) : null),
    projects: cleanProjects(Array.isArray(r.projects) ? (r.projects as Row[]) : []),
    sources: cleanSources(Array.isArray(r.sources) ? (r.sources as Row[]) : []),
    notes: str(r.notes),
    imagePath: str(r.image_path),
  };
}

function failure(error: { code?: string; message: string }): Error {
  if (missingTable(error.code)) return new Error(VEILLE_UNAVAILABLE);
  if (error.code === "42501") return new Error(SUBSCRIPTION_REQUIRED);
  if (/skill_post_source_one/.test(error.message)) return new Error("Ce post est déjà dans ta veille (même adresse).");
  if (/skill_post_cap/.test(error.message)) return new Error("Trop de fiches gardées : retire celles qui ne servent plus.");
  if (error.code === "23514") return new Error("Un champ est trop long ou n'a pas la forme attendue.");
  console.warn("[kairo/veille] écriture refusée :", error.code ?? "sans code");
  return new Error("L'enregistrement n'a pas abouti. Réessaie.");
}

export type VeilleRead =
  | { available: true; posts: SkillPost[]; images: Record<string, string>; targets: boolean }
  | { available: false };

export async function readPosts(sb: SupabaseClient, userId?: string | null): Promise<VeilleRead> {
  const query = (cols: string) =>
    sb.from("skill_post").select(cols).order("saved_on", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
  let targets = true;
  let { data, error } = await query(COLS);
  if (error && missingColumn(error.code)) {
    targets = false;
    ({ data, error } = await query(COLS_221));
  }
  if (error) {
    if (missingTable(error.code)) return { available: false };
    throw failure(error);
  }
  const posts = ((data ?? []) as unknown as Row[]).map(toPost);
  if (targets && userId) await settleImages(sb, userId, posts);
  return { available: true, posts, images: targets ? await signImages(sb, posts) : {}, targets };
}

/** Les URL signées des captures, par fiche. Une capture absente du bucket : la fiche s'affiche sans. */
async function signImages(sb: SupabaseClient, posts: readonly SkillPost[]): Promise<Record<string, string>> {
  const withImage = posts.filter((p) => p.imagePath);
  if (!withImage.length) return {};
  const { data, error } = await sb.storage.from(IMAGE_BUCKET).createSignedUrls(
    withImage.map((p) => p.imagePath as string),
    IMAGE_LINK_SECONDS,
  );
  if (error || !data) return {};
  const byPath = new Map(data.filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
  const out: Record<string, string> = {};
  for (const p of withImage) {
    const url = byPath.get(p.imagePath as string);
    if (url) out[p.id] = url;
  }
  return out;
}

/**
 * Range les captures en attente dans le bucket. Le MCP a DÉJÀ inscrit sur la fiche le chemin et
 * l'empreinte des octets attendus (`image_path`, `image_sha256` : ce qu'`annuler` sait défaire) ;
 * la boîte ne porte que les octets. Une capture que la fiche n'attend plus (annulée, remplacée,
 * fiche retirée) est jetée. Les objets que plus aucune fiche
 * ne vise sont retirés au même moment. Une étape qui échoue est tue : la fiche reste lisible, on
 * réessaiera à la prochaine visite.
 */
async function settleImages(sb: SupabaseClient, userId: string, posts: SkillPost[]): Promise<void> {
  // Les octets un par un : vingt captures de 4 Mo ne passent pas dans une seule réponse.
  const { data: pending, error } = await sb.from("skill_post_image_inbox").select("post_id,mime,sha256").limit(20);
  const waiting = error ? [] : ((pending ?? []) as Row[]);
  if (waiting.length) {
    const ids = waiting.map((w) => String(w.post_id));
    const { data: wanted } = await sb.from("skill_post").select("id,image_path,image_sha256").in("id", ids);
    const expected = new Map(((wanted ?? []) as Row[]).map((r) => [String(r.id), r]));
    for (const row of waiting) {
      const id = String(row.post_id);
      const mime = row.mime as Mime;
      const path = `${userId}/${id}.${EXT[mime] ?? "?"}`;
      const post = expected.get(id);
      if (post?.image_path === path && post.image_sha256 === row.sha256) {
        const { data } = await sb.from("skill_post_image_inbox").select("data").eq("post_id", id).maybeSingle();
        const bytes = bytea((data as Row | null)?.data);
        if (!bytes) continue;
        // Pas de mise à jour d'un objet (politique du bucket) : l'ancien part, le nouveau se dépose.
        await sb.storage.from(IMAGE_BUCKET).remove([path]);
        const up = await sb.storage.from(IMAGE_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
        if (up.error) continue;
      }
      // Rangée, ou plus attendue (annulée, remplacée, fiche retirée) : la boîte se vide.
      await sb.from("skill_post_image_inbox").delete().eq("post_id", id);
    }
  }
  await sweepImages(sb, userId, posts);
}

/** Retire du bucket les captures du compte que plus aucune fiche ne vise. */
async function sweepImages(sb: SupabaseClient, userId: string, posts: readonly SkillPost[]): Promise<void> {
  const { data, error } = await sb.storage.from(IMAGE_BUCKET).list(userId, { limit: 1000 });
  if (error || !data?.length) return;
  const kept = new Set(posts.map((p) => p.imagePath).filter(Boolean));
  const orphans = data.map((o) => `${userId}/${o.name}`).filter((path) => !kept.has(path));
  if (orphans.length) await sb.storage.from(IMAGE_BUCKET).remove(orphans);
}

/** Les octets d'une colonne bytea telle que PostgREST la rend (`\x` + hexadécimal). */
function bytea(v: unknown): Uint8Array | null {
  if (typeof v !== "string" || !/^\\x(?:[0-9a-f]{2})+$/i.test(v)) return null;
  return new Uint8Array(Buffer.from(v.slice(2), "hex"));
}

export interface PostInput {
  summary: string;
  skills: string[];
  author: string | null;
  sourceUrl: string | null;
  postedOn: string | null;
  savedOn: string;
  /** Un retrait annulé garde d'où venait la fiche (vault, Claude). */
  origin?: SkillPost["origin"];
  role?: string | null;
  priority?: SkillPost["priority"];
  projects?: TargetProject[];
  sources?: TargetSource[];
  notes?: string | null;
}

/** Les colonnes de la cible ne s'écrivent que si elles portent quelque chose (fiche sans la 222 : inchangée). */
function targetCols(input: Partial<PostInput>): Row {
  const out: Row = {};
  if (input.role) out.role = input.role;
  if (input.priority && Object.keys(input.priority).length) out.skill_priority = input.priority;
  if (input.projects?.length) out.projects = input.projects;
  if (input.sources?.length) out.sources = input.sources;
  if (input.notes) out.notes = input.notes;
  return out;
}

export async function insertPost(sb: SupabaseClient, input: PostInput, id?: string): Promise<SkillPost> {
  const target = targetCols(input);
  const { data, error } = await sb
    .from("skill_post")
    .insert({
      ...(id ? { id } : {}),
      summary: input.summary,
      skills: input.skills,
      author: input.author,
      source_url: input.sourceUrl,
      posted_on: input.postedOn,
      saved_on: input.savedOn,
      origin: input.origin ?? "app",
      ...target,
    })
    .select(Object.keys(target).length ? COLS : COLS_221)
    .single();
  if (error) throw failure(error);
  return toPost(data as unknown as Row);
}

/** Ce qu'une modification peut changer (l'image ne se change pas ici). */
export type PostPatch = Partial<Pick<PostInput, "summary" | "skills" | "author" | "sourceUrl" | "postedOn" | "role" | "priority" | "projects" | "sources" | "notes">>;

export async function updatePost(sb: SupabaseClient, id: string, patch: PostPatch): Promise<SkillPost> {
  const row: Row = {};
  if (patch.summary !== undefined) row.summary = patch.summary;
  if (patch.skills !== undefined) row.skills = patch.skills;
  if (patch.author !== undefined) row.author = patch.author;
  if (patch.sourceUrl !== undefined) row.source_url = patch.sourceUrl;
  if (patch.postedOn !== undefined) row.posted_on = patch.postedOn;
  if (patch.role !== undefined) row.role = patch.role;
  if (patch.priority !== undefined) row.skill_priority = patch.priority;
  if (patch.projects !== undefined) row.projects = patch.projects;
  if (patch.sources !== undefined) row.sources = patch.sources;
  if (patch.notes !== undefined) row.notes = patch.notes;
  const { data, error } = await sb.from("skill_post").update(row).eq("id", id).select(COLS);
  if (error) throw failure(error);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) throw new Error("Cette fiche n'existe plus. Recharge la page.");
  return toPost(rows[0]);
}

/**
 * Retire une fiche. Sa capture reste un moment dans le bucket (« Annuler » la retrouve) ; la
 * prochaine lecture de la page la retire si la fiche n'est pas revenue.
 */
export async function deletePost(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("skill_post").delete().eq("id", id);
  if (error) throw failure(error);
}

/** Retire la capture d'une fiche (la ligne d'abord ; l'objet part à la prochaine lecture). */
export async function clearImage(sb: SupabaseClient, id: string): Promise<SkillPost> {
  const { data, error } = await sb.from("skill_post").update({ image_path: null, image_mime: null, image_bytes: null, image_sha256: null }).eq("id", id).select(COLS);
  if (error) throw failure(error);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) throw new Error("Cette fiche n'existe plus. Recharge la page.");
  return toPost(rows[0]);
}

/** Remet une capture retirée avec sa fiche (annuler un retrait), si l'objet est encore là. */
export async function restoreImage(sb: SupabaseClient, id: string, path: string): Promise<void> {
  const mime = (Object.entries(EXT).find(([, ext]) => path.endsWith(`.${ext}`))?.[0] ?? null) as Mime | null;
  if (!mime) return;
  const parts = path.split("/");
  const { data } = await sb.storage.from(IMAGE_BUCKET).list(parts[0], { search: parts[1], limit: 1 });
  const size = (data?.[0]?.metadata as { size?: number } | undefined)?.size;
  if (!data?.length || !size) return;
  await sb.from("skill_post").update({ image_path: path, image_mime: mime, image_bytes: size }).eq("id", id);
}
