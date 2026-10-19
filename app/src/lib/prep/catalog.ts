/**
 * Le catalogue PUBLIC assemblé, et ses recherches — pur. Une entreprise se retrouve par son nom
 * ou un de ses alias déclarés (clé normalisée du Réseau, égalité seulement, jamais par
 * ressemblance) ; une entreprise sans fiche propre hérite de sa catégorie.
 */
import type { Exercise, InterviewKind } from "../interviews/model";
import { orgNameKey } from "../reseau/capture";
import { CATEGORIES } from "./data/categories";
import { COMPANIES } from "./data/companies";
import { EXERCISES } from "./data/exercises";
import type { Catalog, CatalogExercise, Category, CompanySheet, PracticeTag, Round } from "./types";

export const CATALOG: Catalog = { categories: CATEGORIES, companies: COMPANIES, exercises: EXERCISES };

/** Une entreprise du catalogue : sa fiche si elle en a une, sinon ce qu'elle hérite de sa catégorie. */
export interface CompanyEntry {
  key: string;
  name: string;
  category: Category;
  sheet: CompanySheet | null;
}

export function categoryByKey(key: string, catalog: Catalog = CATALOG): Category | null {
  return catalog.categories.find((c) => c.key === key) ?? null;
}

export function companyByKey(key: string, catalog: Catalog = CATALOG): CompanyEntry | null {
  const sheet = catalog.companies.find((c) => c.key === key) ?? null;
  if (sheet) {
    const category = categoryByKey(sheet.categoryKey, catalog);
    return category ? { key: sheet.key, name: sheet.name, category, sheet } : null;
  }
  for (const category of catalog.categories) {
    const member = category.members.find((m) => m.key === key);
    if (member) return { key: member.key, name: member.name, category, sheet: null };
  }
  return null;
}

/** Toutes les entreprises du catalogue (fiches et membres), une fois chacune. */
export function allCompanies(catalog: Catalog = CATALOG): CompanyEntry[] {
  const keys = [...new Set([...catalog.companies.map((c) => c.key), ...catalog.categories.flatMap((c) => c.members.map((m) => m.key))])];
  return keys.flatMap((k) => {
    const entry = companyByKey(k, catalog);
    return entry ? [entry] : [];
  });
}

/** L'entreprise du catalogue que ce nom désigne (« Millennium Management » → millennium), ou null. */
export function resolveCompany(name: string | null | undefined, catalog: Catalog = CATALOG): CompanyEntry | null {
  const key = orgNameKey(name ?? "");
  if (!key) return null;
  for (const sheet of catalog.companies) {
    if ([sheet.name, ...sheet.aliases].some((n) => orgNameKey(n) === key)) return companyByKey(sheet.key, catalog);
  }
  for (const category of catalog.categories) {
    for (const m of category.members) {
      if ([m.name, ...m.aliases].some((n) => orgNameKey(n) === key)) return companyByKey(m.key, catalog);
    }
  }
  return null;
}

export { roundKey } from "./logic";

export function roundByKey(key: string | null | undefined, catalog: Catalog = CATALOG): { company: CompanySheet; round: Round } | null {
  const [companyKey, slug] = (key ?? "").split(":");
  const company = catalog.companies.find((c) => c.key === companyKey);
  const round = company?.rounds.find((r) => r.slug === slug);
  return company && round ? { company, round } : null;
}

export function exerciseByKey(key: string, catalog: Catalog = CATALOG): CatalogExercise | null {
  return catalog.exercises.find((e) => e.key === key) ?? null;
}

/** Les exercices inventés d'une ou plusieurs familles, dans l'ordre du catalogue. */
export function exercisesFor(tags: PracticeTag[], catalog: Catalog = CATALOG): CatalogExercise[] {
  return catalog.exercises.filter((e) => e.tags.some((t) => tags.includes(t)));
}

/** Le code de départ d'un exercice inventé : ses imports, puis la fonction à écrire (copie : `practice_variants.starter`). */
export function starterOf(ex: Pick<CatalogExercise, "imports" | "signature">): string {
  const head = ex.imports.length ? `${ex.imports.join("\n")}\n\n\n` : "";
  return `${head}def ${ex.signature}:\n    # Ton code ici\n    raise NotImplementedError\n`;
}

/** Ce que voit l'écran pour chaque famille d'exercices. */
export const PRACTICE_TAG_LABELS: Record<PracticeTag, string> = {
  "pandas-market": "Code sur données de marché",
  probability: "Probabilités",
  statistics: "Statistiques",
  "market-making": "Tenue de marché",
};

/** Ce qu'un exercice inventé (du catalogue, ou une variante) doit donner pour se jouer dans « S'entraîner ». */
export interface InventedSource {
  id: string;
  title: string;
  difficulty: Exercise["difficulty"];
  summary: string | null;
  statement: string;
  rules: string[];
  signature: string;
  imports: string[];
  exampleTests: string;
  timeLimitMinutes: number | null;
}

/**
 * Un exercice inventé, présenté comme un exercice de « S'entraîner » : mes tests s'il y en a,
 * sinon ses tests d'exemple ; pas d'entretien, pas de réponses.
 */
export function inventedExercise(src: InventedSource, myTests: string | null): Exercise {
  return {
    id: src.id,
    interviewId: "",
    position: 0,
    title: src.title,
    difficulty: src.difficulty,
    format: null,
    summary: src.summary,
    statement: src.statement,
    rules: src.rules,
    pitfalls: [],
    toPractice: [],
    signature: src.signature,
    starterCode: starterOf(src),
    oralPrompt: null,
    tests: myTests ?? src.exampleTests,
    timeLimitMinutes: src.timeLimitMinutes,
    readyAt: null,
  };
}

/** Un type de tour commun à toutes les fiches d'une catégorie, et chez combien il est vérifié. */
export interface CommonKind {
  kind: InterviewKind;
  sheets: number;
  /** Les fiches où un tour de ce type est confirmé par une source officielle. */
  official: number;
}

/**
 * Ce qui est commun aux fiches d'une catégorie : les types de tour présents dans TOUTES ses
 * fiches (il en faut au moins deux pour parler de point commun), avec leur niveau : jamais
 * « commun » sans dire chez combien c'est officiel.
 */
export function commonGround(category: Category, catalog: Catalog = CATALOG): { sheets: CompanySheet[]; kinds: CommonKind[] } {
  const sheets = catalog.companies.filter((c) => c.categoryKey === category.key);
  if (sheets.length < 2) return { sheets, kinds: [] };
  const rounds = sheets.map((s) => s.rounds.filter((r) => !r.final));
  const [first, ...rest] = rounds.map((rs) => new Set(rs.map((r) => r.kind)));
  return {
    sheets,
    kinds: [...first]
      .filter((k) => rest.every((set) => set.has(k)))
      .map((kind) => ({
        kind,
        sheets: sheets.length,
        official: rounds.filter((rs) => rs.some((r) => r.kind === kind && r.reliability === "official")).length,
      })),
  };
}
