/**
 * Leviers › Veille compétences (migration 221, `skill_post`) : les fiches de veille du compte et
 * les compétences les plus citées. Façade typée de `app/src/lib/leviers/veille.ts` (copie générée
 * dans `generated/training.ts`, `npm run sync:training`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import * as gen from "./generated/training.js";
import { jour, lireOuAbsent } from "./lecture.js";
import { personText } from "./ressources.js";

export interface SkillPost {
  id: string;
  summary: string;
  skills: string[];
  author: string | null;
  sourceUrl: string | null;
  postedOn: string | null;
  savedOn: string;
  origin: "app" | "mcp" | "vault";
}
export interface CitedSkill {
  key: string;
  label: string;
  count: number;
  lastOn: string;
  posts: string[];
}

export const citedSkills = gen.citedSkills as (posts: readonly SkillPost[]) => CitedSkill[];
export const cleanSkills = gen.cleanSkills as (raw: readonly string[]) => string[];
export const skillKey = gen.skillKey as (label: string) => string;

export const VEILLE_COLUMNS = "id,summary,skills,author,source_url,posted_on,saved_on,origin,created_at,updated_at";

type PostRow = {
  id: string;
  summary: string;
  skills: string[] | null;
  author: string | null;
  source_url: string | null;
  posted_on: string | null;
  saved_on: string;
  origin: string;
};

export function toPost(r: PostRow): SkillPost {
  return {
    id: String(r.id),
    summary: personText(r.summary, 600) ?? "",
    skills: (r.skills ?? []).filter((s): s is string => typeof s === "string"),
    author: personText(r.author, 200),
    sourceUrl: r.source_url ?? null,
    postedOn: jour(r.posted_on),
    savedOn: jour(r.saved_on) ?? "",
    origin: r.origin === "mcp" || r.origin === "vault" ? r.origin : "app",
  };
}

/** Les fiches du compte, la plus récente d'abord. 221 absente → `disponible: false`. */
export async function readPosts(sb: SupabaseClient): Promise<{ disponible: boolean; posts: SkillPost[] }> {
  const lu = await lireOuAbsent<PostRow>(() =>
    sb.from("skill_post").select(VEILLE_COLUMNS).order("saved_on", { ascending: false }).limit(2000),
  );
  return { disponible: lu.disponible, posts: lu.rows.map(toPost) };
}
