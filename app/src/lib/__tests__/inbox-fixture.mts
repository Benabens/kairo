/**
 * Jeu d'offres SYNTHÉTIQUE et déterministe pour les tests de la vue de l'Inbox :
 * tous les cas limites des règles (paliers, score provisoire, échéances passées /
 * proches / lointaines, événements en cours, télétravail, lieux et entreprises à
 * casse et accents variables, familles de sources, kind hors nomenclature, jours
 * de scrape de part et d'autre du seuil de « nouveau »).
 */
import type { OpportunityRow } from "../data";

/** Générateur pseudo-aléatoire à graine (mulberry32) : mêmes lignes à chaque lancement. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FIXTURE_TODAY = "2026-10-01";
export const FIXTURE_LAST_VISIT = "2026-09-30T00:00:00.000Z";

const SPACES = ["internship", "job", "program"] as const;
const KINDS: Record<string, string[]> = {
  internship: ["internship", "internship", "internship", "stage_bizarre"],
  job: ["job", "job", "cdi"],
  program: ["hackathon", "conference", "scholarship", "excellence_program", "api_credits", "research_program", "lab_request", "inconnu"],
};
const COMPANIES = ["Google", "google", "GOOGLE", "École Polytechnique", "école polytechnique", "Jane Street", "Zürich Insurance", "ZÜRICH INSURANCE", "ABB", "Abb", "Nestlé", "", "Société Générale", "L'Oréal", "X"];
const LOCATIONS = ["Paris, France", "paris", "Zürich, Suisse", "  Lausanne , CH", " Genève , Suisse", "", ",France", "London, UK", "New York, NY, USA", "Remote", "München"];
const SOURCES = ["linkedin", "indeed", "ats:greenhouse:janestreet", "ats:greenhouse:stripe", "ats:lever:mistral", "ats:ashby:openai", "custom:mlh", "custom:manual", "confs.tech", "welcometothejungle", "ats:"];
const REASONS = ["Très proche du profil.", "[heuristique] titre et société seulement", "[heuristique]", "", null, "Stage ML à Zürich, dates compatibles."];

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)];
}
function day(base: string, delta: number): string {
  return new Date(Date.parse(`${base}T00:00:00Z`) + delta * 86_400_000).toISOString().slice(0, 10);
}
function uuid(r: () => number): string {
  const h = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join("");
  return `${h(8)}-${h(4)}-4${h(3)}-a${h(3)}-${h(12)}`;
}

export function fixtureRows(count = 900, seed = 20261001): OpportunityRow[] {
  const r = rng(seed);
  const rows: OpportunityRow[] = [];
  for (let i = 0; i < count; i++) {
    const space = pick(r, SPACES);
    // Scores : beaucoup d'ex æquo (départage par provisoire, date, id), des 0, des NULL.
    const roll = r();
    const score = roll < 0.08 ? null : roll < 0.16 ? 0 : pick(r, [1, 35, 59, 60, 69, 70, 79, 80, 85, 89, 90, 95, 100]);
    // Scrape : autour du seuil de « nouveau » et des bornes d'âge (0, 7, 30 jours).
    const ageDays = pick(r, [-1, 0, 0, 1, 1, 2, 6, 7, 8, 29, 30, 31, 90]);
    const scraped = new Date(Date.parse(`${FIXTURE_TODAY}T00:00:00Z`) - ageDays * 86_400_000 + Math.floor(r() * 86_399_000));
    const dueRoll = r();
    const deadline = dueRoll < 0.35 ? day(FIXTURE_TODAY, pick(r, [-40, -1, 0, 1, 7, 8, 12, 13, 30, 31, 200])) : null;
    const eventRoll = r();
    const starts = eventRoll < 0.3 ? day(FIXTURE_TODAY, pick(r, [-20, -3, -1, 0, 5, 12, 13, 45])) : null;
    const ends = starts && r() < 0.6 ? day(starts, pick(r, [0, 2, 10, 30])) : null;
    rows.push({
      id: uuid(r),
      space,
      kind: pick(r, KINDS[space]),
      title: `Poste ${i}`,
      company: pick(r, COMPANIES),
      location: pick(r, LOCATIONS),
      remote: r() < 0.12,
      url: r() < 0.9 ? `https://exemple.test/offre/${i}` : null,
      salary_min: null,
      salary_max: null,
      currency: null,
      source: pick(r, SOURCES),
      posted_at: r() < 0.9 ? scraped.toISOString().slice(0, 10) : null,
      deadline,
      starts_at: starts,
      ends_at: ends,
      score,
      score_reason: score === null ? null : pick(r, REASONS),
      // Format de PostgREST / to_json : microsecondes et décalage explicite.
      scraped_at: scraped.toISOString().replace("Z", "000+00:00"),
    });
  }
  return rows;
}
