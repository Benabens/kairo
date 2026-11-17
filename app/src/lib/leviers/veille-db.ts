/**
 * Leviers › Veille compétences — lectures et écritures de l'app sous la session du compte
 * (`skill_post`, migration 221 : RLS + paywall). Sans la 221 : « pas encore disponible ».
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUBSCRIPTION_REQUIRED } from "../paywall";
import type { SkillPost } from "./veille";

export const VEILLE_UNAVAILABLE = "La veille compétences n'est pas encore disponible. Réessaie plus tard.";
const COLS = "id,summary,skills,author,source_url,posted_on,saved_on,origin";

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function toPost(r: Row): SkillPost {
  return {
    id: String(r.id),
    summary: String(r.summary ?? ""),
    skills: Array.isArray(r.skills) ? r.skills.filter((s): s is string => typeof s === "string") : [],
    author: str(r.author),
    sourceUrl: str(r.source_url),
    postedOn: str(r.posted_on)?.slice(0, 10) ?? null,
    savedOn: String(r.saved_on ?? "").slice(0, 10),
    origin: r.origin === "mcp" || r.origin === "vault" ? r.origin : "app",
  };
}

function failure(error: { code?: string; message: string }): Error {
  if (error.code === "PGRST205" || error.code === "42P01") return new Error(VEILLE_UNAVAILABLE);
  if (error.code === "42501") return new Error(SUBSCRIPTION_REQUIRED);
  if (/skill_post_source_one/.test(error.message)) return new Error("Ce post est déjà dans ta veille (même adresse).");
  if (/skill_post_cap/.test(error.message)) return new Error("Trop de fiches gardées : retire celles qui ne servent plus.");
  if (error.code === "23514") return new Error("Un champ est trop long ou n'a pas la forme attendue.");
  console.warn("[kairo/veille] écriture refusée :", error.code ?? "sans code");
  return new Error("L'enregistrement n'a pas abouti. Réessaie.");
}

export type VeilleRead = { available: true; posts: SkillPost[] } | { available: false };

export async function readPosts(sb: SupabaseClient): Promise<VeilleRead> {
  const { data, error } = await sb.from("skill_post").select(COLS).order("saved_on", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return { available: false };
    throw failure(error);
  }
  return { available: true, posts: ((data ?? []) as Row[]).map(toPost) };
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
}

export async function insertPost(sb: SupabaseClient, input: PostInput, id?: string): Promise<SkillPost> {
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
    })
    .select(COLS)
    .single();
  if (error) throw failure(error);
  return toPost(data as Row);
}

export async function deletePost(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("skill_post").delete().eq("id", id);
  if (error) throw failure(error);
}
