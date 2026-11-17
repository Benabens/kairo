/**
 * Leviers › Veille compétences — pur : les fiches de veille (un post gardé = une fiche : résumé,
 * compétences citées, source, date ; `skill_post`, migration 221) et les compétences les plus
 * citées. Une compétence se compare par la clé du vocabulaire des questions (« PostgreSQL » = SQL),
 * sinon par son nom normalisé : la même clé relie « les plus citées » aux questions d'entraînement.
 *
 * Le MCP en garde une copie générée (`npm run sync:training`).
 */
import { normalizeTag, tagLabel, vocabularyKey } from "../questions/tags";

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
}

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

export interface CitedSkill {
  key: string;
  label: string;
  /** Nombre de fiches qui la citent. */
  count: number;
  /** Le jour de la fiche la plus récente qui la cite. */
  lastOn: string;
  /** Les fiches qui la citent, dans l'ordre reçu. */
  posts: string[];
}

/** Les compétences les plus citées : la plus citée d'abord, puis la plus récente, puis l'alphabet. */
export function citedSkills(posts: readonly SkillPost[]): CitedSkill[] {
  const by = new Map<string, CitedSkill & { names: Map<string, number> }>();
  for (const p of posts) {
    const day = p.postedOn ?? p.savedOn;
    for (const label of cleanSkills(p.skills)) {
      const key = skillKey(label);
      let c = by.get(key);
      if (!c) by.set(key, (c = { key, label, count: 0, lastOn: day, posts: [], names: new Map() }));
      if (c.posts.includes(p.id)) continue;
      c.count += 1;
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
    .sort((a, b) => b.count - a.count || b.lastOn.localeCompare(a.lastOn) || a.label.localeCompare(b.label, "fr"));
}
