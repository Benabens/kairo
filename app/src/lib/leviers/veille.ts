/**
 * Leviers › Veille compétences — pur : les fiches de veille (un post gardé = une fiche : résumé,
 * compétences citées, source, date ; `skill_post`, migration 221) et les compétences les plus
 * citées. Une fiche peut être une CIBLE (222) : « ce que je viserais pour devenir <rôle> » — le
 * rôle visé, la priorité de chaque compétence, les projets à faire (cochables), d'autres sources,
 * des notes et la capture du post. Une compétence se compare par la clé du vocabulaire des questions (« PostgreSQL » = SQL),
 * sinon par son nom normalisé : la même clé relie « les plus citées » aux questions d'entraînement.
 *
 * Le MCP en garde une copie générée (`npm run sync:training`).
 */
import { normalizeTag, tagLabel, vocabularyKey } from "../questions/tags";

export type SkillPriority = "core" | "useful" | "bonus";
export const SKILL_PRIORITIES: readonly SkillPriority[] = ["core", "useful", "bonus"];
export const PRIORITY_LABELS: Record<SkillPriority, string> = { core: "Indispensable", useful: "Utile", bonus: "En plus" };

/**
 * Un champ vide n'est jamais écrit : la base (222, `skill_post_projects_ok` / `_sources_ok`)
 * refuse une clé à `null` — absente ou texte. Les nettoyeurs ci-dessous omettent donc la clé.
 */
export interface TargetProject {
  title: string;
  detail?: string | null;
  done: boolean;
}

export interface TargetSource {
  url: string;
  title?: string | null;
  author?: string | null;
}

export interface SkillPost {
  id: string;
  summary: string;
  skills: string[];
  author: string | null;
  sourceUrl: string | null;
  /** Le jour du post, quand on le connaît. */
  postedOn: string | null;
  /** Le jour où la personne l'a gardé. */
  savedOn: string;
  origin: "app" | "mcp" | "vault";
  /** Le rôle visé (222) : une fiche avec un rôle est une cible. */
  role: string | null;
  /** La priorité d'une compétence citée, par son libellé tel qu'écrit dans `skills`. */
  priority: Record<string, SkillPriority>;
  projects: TargetProject[];
  sources: TargetSource[];
  notes: string | null;
  /** La capture rangée (chemin du bucket privé), ou null. */
  imagePath: string | null;
}

export const MAX_PROJECTS = 30;
export const MAX_SOURCES = 10;
export const MAX_NOTES = 2000;
export const MAX_ROLE = 120;

export const MAX_SKILLS = 40;
export const MAX_SKILL_LENGTH = 60;

/** La clé de comparaison d'une compétence citée. */
export function skillKey(label: string): string {
  return vocabularyKey(label) ?? normalizeTag(label);
}

/** Les compétences d'une fiche, nettoyées : espaces, vides, doublons (même clé), longueur, nombre. */
export function cleanSkills(raw: readonly string[]): string[] {
  const out = new Map<string, string>();
  for (const r of raw) {
    const label = r.replace(/\s+/g, " ").trim().slice(0, MAX_SKILL_LENGTH).trim();
    const key = label ? skillKey(label) : "";
    if (key && !out.has(key)) out.set(key, label);
  }
  return [...out.values()].slice(0, MAX_SKILLS);
}

/** L'adresse d'un post sans ce qui ne sert qu'au suivi (utm_, trk…) ni l'ancre. Null : pas une adresse https. */
export function cleanSourceUrl(raw: string): string | null {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "https:" || !u.hostname) return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|rcm|trk|trackingId|lipi)/i.test(k)) u.searchParams.delete(k);
    const out = u.toString();
    return out.length <= 2000 ? out : null;
  } catch {
    return null;
  }
}

const line = (v: unknown, max: number): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "";
  return t || null;
};

const isPriority = (v: unknown): v is SkillPriority => v === "core" || v === "useful" || v === "bonus";

/**
 * La priorité de chaque compétence d'une fiche, gardée seulement pour une compétence qu'elle cite
 * (comparée par sa clé : « python » vise « Python ») et rangée sous le libellé de la fiche.
 */
export function cleanPriority(skills: readonly string[], raw: Readonly<Record<string, unknown>> | null | undefined): Record<string, SkillPriority> {
  const byKey = new Map(skills.map((s) => [skillKey(s), s]));
  const out: Record<string, SkillPriority> = {};
  for (const [name, level] of Object.entries(raw ?? {})) {
    const label = byKey.get(skillKey(String(name)));
    if (label && isPriority(level) && !(label in out)) out[label] = level;
  }
  return out;
}

/** Les projets d'une cible : titres nettoyés, sans doublon (même titre), 30 au plus. */
export function cleanProjects(raw: readonly { title?: unknown; detail?: unknown; done?: unknown }[] | null | undefined): TargetProject[] {
  const seen = new Set<string>();
  const out: TargetProject[] = [];
  for (const r of raw ?? []) {
    const title = line(r?.title, 200);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const detail = line(r?.detail, 500);
    out.push({ title, ...(detail ? { detail } : {}), done: r?.done === true });
    if (out.length >= MAX_PROJECTS) break;
  }
  return out;
}

/** Les sources d'une cible : adresses https nettoyées, sans doublon, 10 au plus ; une adresse invalide est écartée. */
export function cleanSources(raw: readonly { url?: unknown; title?: unknown; author?: unknown }[] | null | undefined): TargetSource[] {
  const seen = new Set<string>();
  const out: TargetSource[] = [];
  for (const r of raw ?? []) {
    const url = typeof r?.url === "string" ? cleanSourceUrl(r.url) : null;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = line(r?.title, 200);
    const author = line(r?.author, 200);
    out.push({ url, ...(title ? { title } : {}), ...(author ? { author } : {}) });
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}

/** Les projets faits sur le total. */
export function projectProgress(post: Pick<SkillPost, "projects">): { done: number; total: number } {
  return { done: post.projects.filter((p) => p.done).length, total: post.projects.length };
}

export interface CitedSkill {
  key: string;
  label: string;
  /** Nombre de fiches qui la citent. */
  count: number;
  /** Nombre de fiches qui la disent indispensable. */
  core: number;
  /** Les rôles visés des cibles qui la citent (sans doublon, dans l'ordre reçu). */
  roles: string[];
  /** Le jour de la fiche la plus récente qui la cite. */
  lastOn: string;
  /** Les fiches qui la citent, dans l'ordre reçu. */
  posts: string[];
}

/**
 * Les compétences les plus citées : la plus citée d'abord, puis la plus souvent indispensable, puis
 * la plus récente, puis l'alphabet. Une compétence compte une fois par fiche (jamais un poids inventé).
 */
export function citedSkills(posts: readonly SkillPost[]): CitedSkill[] {
  const by = new Map<string, CitedSkill & { names: Map<string, number> }>();
  for (const p of posts) {
    const day = p.postedOn ?? p.savedOn;
    for (const label of cleanSkills(p.skills)) {
      const key = skillKey(label);
      let c = by.get(key);
      if (!c) by.set(key, (c = { key, label, count: 0, core: 0, roles: [], lastOn: day, posts: [], names: new Map() }));
      if (c.posts.includes(p.id)) continue;
      c.count += 1;
      if (priorityOf(p, label) === "core") c.core += 1;
      if (p.role && !c.roles.includes(p.role)) c.roles.push(p.role);
      c.posts.push(p.id);
      if (day > c.lastOn) c.lastOn = day;
      c.names.set(label, (c.names.get(label) ?? 0) + 1);
    }
  }
  return [...by.values()]
    .map(({ names, ...c }) => {
      // Le nom du vocabulaire quand il le connaît, sinon le nom le plus écrit.
      const known = vocabularyKey(c.key) === c.key ? tagLabel(c.key) : null;
      const written = [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))[0]?.[0] ?? c.label;
      return { ...c, label: known ?? written };
    })
    .sort((a, b) => b.count - a.count || b.core - a.core || b.lastOn.localeCompare(a.lastOn) || a.label.localeCompare(b.label, "fr"));
}

/** La priorité d'une compétence dans une fiche (comparée par sa clé), ou null. */
export function priorityOf(post: Pick<SkillPost, "priority">, label: string): SkillPriority | null {
  const key = skillKey(label);
  for (const [name, level] of Object.entries(post.priority ?? {})) if (skillKey(name) === key) return level;
  return null;
}
