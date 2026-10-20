/**
 * Recherche d'offres (⌘K) — helpers purs, partagés par le client (résultats
 * instantanés sur les offres déjà chargées) et le serveur (requête Supabase
 * sur tout le catalogue, fixtures en mémoire), pour que les deux disent la
 * même chose : chaque mot de la requête doit apparaître dans le titre ou la
 * société, sans tenir compte de la casse.
 */
import type { Opportunity } from "./types";

/** Résultats maximum d'une recherche (locale, serveur, ou fusionnée). */
export const SEARCH_LIMIT = 40;

/** Longueur minimale d'une requête (mots concaténés) pour chercher. */
export const SEARCH_MIN_CHARS = 2;

/** Au-delà, les mots supplémentaires sont ignorés (autant de filtres SQL). */
const MAX_WORDS = 5;

/** Mots d'une requête : minuscules, vides retirés, plafonnés. */
export function searchWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
}

/** Vrai si chaque mot apparaît dans le titre ou la société (même règle que
 *  la requête serveur `title ilike %mot% or company ilike %mot%`). */
export function matchesWords(
  opp: Pick<Opportunity, "title" | "company">,
  words: string[],
): boolean {
  if (words.length === 0) return false;
  const title = opp.title.toLowerCase();
  const company = opp.company.toLowerCase();
  return words.every((w) => title.includes(w) || company.includes(w));
}

/** Texte replié pour filtrer les entrées statiques de la palette (navigation,
 *  actions) : minuscules, sans accents — « regl » trouve « Réglages ». */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

/**
 * Résultats de ⌘K : une offre dont l'annonce est retirée (125) ne passe jamais devant une offre
 * ouverte — elle descend dans son propre groupe, marquée. Chaque groupe garde son ordre.
 */
export function splitRetired<T extends { id: string }>(results: T[], retiredIds: ReadonlySet<string>): { open: T[]; retired: T[] } {
  const open: T[] = [];
  const retired: T[] = [];
  for (const r of results) (retiredIds.has(r.id) ? retired : open).push(r);
  return { open, retired };
}
