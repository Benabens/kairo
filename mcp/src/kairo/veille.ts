/**
 * Leviers › Veille compétences (migrations 221-222, `skill_post`) : les fiches de veille du compte,
 * les cibles (« ce que je viserais pour devenir <rôle> » : priorités, projets, sources, notes,
 * capture) et les compétences les plus demandées. Façade typée de `app/src/lib/leviers/veille.ts`
 * (copie générée dans `generated/training.ts`, `npm run sync:training`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as gen from "./generated/training.js";
import { jour, lireOuAbsent } from "./lecture.js";
import { personText } from "./ressources.js";

export type SkillPriority = "core" | "useful" | "bonus";
export interface TargetProject {
  title: string;
  detail: string | null;
  done: boolean;
}
export interface TargetSource {
  url: string;
  title: string | null;
  author: string | null;
}
export interface SkillPost {
  id: string;
  summary: string;
  skills: string[];
  author: string | null;
  sourceUrl: string | null;
  postedOn: string | null;
  savedOn: string;
  origin: "app" | "mcp" | "vault";
  role: string | null;
  priority: Record<string, SkillPriority>;
  projects: TargetProject[];
  sources: TargetSource[];
  notes: string | null;
  imagePath: string | null;
}
export interface CitedSkill {
  key: string;
  label: string;
  count: number;
  /** Fiches qui la disent indispensable. */
  core: number;
  lastOn: string;
  posts: string[];
}

export const citedSkills = gen.citedSkills as (posts: readonly SkillPost[]) => CitedSkill[];
export const cleanSkills = gen.cleanSkills as (raw: readonly string[]) => string[];
export const skillKey = gen.skillKey as (label: string) => string;
export const cleanSourceUrl = gen.cleanSourceUrl as (raw: string) => string | null;
export const cleanPriority = gen.cleanPriority as (
  skills: readonly string[],
  raw: Readonly<Record<string, unknown>> | null | undefined,
) => Record<string, SkillPriority>;
export const cleanProjects = gen.cleanProjects as (
  raw: readonly { title?: unknown; detail?: unknown; done?: unknown }[] | null | undefined,
) => TargetProject[];
export const cleanSources = gen.cleanSources as (
  raw: readonly { url?: unknown; title?: unknown; author?: unknown }[] | null | undefined,
) => TargetSource[];
export const projectProgress = gen.projectProgress as (post: Pick<SkillPost, "projects">) => { done: number; total: number };
export const PRIORITY_LABELS = gen.PRIORITY_LABELS as Record<SkillPriority, string>;
export const MAX_PROJECTS = gen.MAX_PROJECTS as number;
export const MAX_SOURCES = gen.MAX_SOURCES as number;
export const MAX_NOTES = gen.MAX_NOTES as number;
export const MAX_ROLE = gen.MAX_ROLE as number;

/** Les colonnes de la 221 seule (base sans la 222 : fiches lues sans rien de la cible). */
const COLUMNS_221 = "id,summary,skills,author,source_url,posted_on,saved_on,origin,created_at,updated_at";
/** Tout ce qu'une fiche porte (222) : de quoi la lire, la modifier et la remettre à l'identique. */
export const VEILLE_COLUMNS = `${COLUMNS_221},role,skill_priority,projects,sources,notes,image_path,image_mime,image_bytes,image_sha256`;

export type PostRow = Record<string, unknown>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function toPost(r: PostRow): SkillPost {
  const skills = (Array.isArray(r.skills) ? r.skills : []).filter((s): s is string => typeof s === "string");
  return {
    id: String(r.id),
    summary: personText(r.summary, 600) ?? "",
    skills,
    author: personText(r.author, 200),
    sourceUrl: typeof r.source_url === "string" ? r.source_url : null,
    postedOn: jour(r.posted_on),
    savedOn: jour(r.saved_on) ?? "",
    origin: r.origin === "mcp" || r.origin === "vault" ? r.origin : "app",
    role: personText(r.role, MAX_ROLE),
    priority: cleanPriority(skills, isRecord(r.skill_priority) ? r.skill_priority : null),
    projects: cleanProjects(Array.isArray(r.projects) ? (r.projects as PostRow[]) : []),
    sources: cleanSources(Array.isArray(r.sources) ? (r.sources as PostRow[]) : []),
    notes: personText(r.notes, MAX_NOTES),
    imagePath: typeof r.image_path === "string" && r.image_path ? r.image_path : null,
  };
}

/** Colonne inconnue : la 222 n'est pas encore appliquée. */
export const colonneAbsente = (e: { code?: string } | null | undefined) => e?.code === "42703" || e?.code === "PGRST204";

/** Les fiches du compte, la plus récente d'abord. 221 absente → `disponible: false` ; 222 absente → `cibles: false`. */
export async function readPosts(sb: SupabaseClient): Promise<{ disponible: boolean; cibles: boolean; posts: SkillPost[] }> {
  const query = (cols: string) => sb.from("skill_post").select(cols).order("saved_on", { ascending: false }).limit(2000);
  const probe = await query(VEILLE_COLUMNS);
  const cibles = !colonneAbsente(probe.error);
  const lu = await lireOuAbsent<PostRow>(async () => (cibles ? probe : query(COLUMNS_221)) as never);
  return { disponible: lu.disponible, cibles, posts: lu.rows.map(toPost) };
}

/** Une fiche du compte par son identifiant, toutes colonnes (de quoi la remettre à l'identique). */
export async function readRow(sb: SupabaseClient, id: string): Promise<PostRow | null> {
  const { data, error } = await sb.from("skill_post").select(`${VEILLE_COLUMNS},user_id`).eq("id", id).limit(1);
  if (error) throw error;
  return ((data ?? []) as PostRow[])[0] ?? null;
}
