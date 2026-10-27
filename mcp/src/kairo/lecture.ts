/**
 * Lecture d'une table ou d'une fonction née d'une migration RÉCENTE (entretiens 142-143, leviers
 * 185, courrier 155-176…) : sur une base qui ne l'a pas encore, PostgREST répond « table / fonction
 * absente ». L'outil le DIT (`disponible: false`) au lieu de rendre une liste vide trompeuse ou une
 * panne — même règle que les pages de l'app (« pas encore disponible »).
 *
 * Toute autre erreur suit `fromDbError` (session refusée, panne réessayable) : rien n'est caché.
 */
import { fromDbError } from "../core/errors.js";

/** Table / fonction / colonne absente (migration pas encore appliquée sur cette base). */
export const MISSING_CODES = new Set(["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"]);

export type DbResult = { data: unknown; error: { message: string; code?: string } | null };

export type Lu<T> = { disponible: true; rows: T[] } | { disponible: false; rows: [] };

export async function lireOuAbsent<T>(run: () => PromiseLike<DbResult>): Promise<Lu<T>> {
  const { data, error } = await run();
  if (error) {
    if (MISSING_CODES.has(error.code ?? "")) return { disponible: false, rows: [] };
    throw fromDbError(error);
  }
  return { disponible: true, rows: Array.isArray(data) ? (data as T[]) : data ? [data as T] : [] };
}

/** Jour AAAA-MM-JJ d'une date ou d'un horodatage ; null sinon. */
export const jour = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function plusJours(today: string, n: number): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export const chaines = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim()) : [];

export const PAS_ENCORE = (quoi: string) =>
  `${quoi} : pas encore disponible sur ton compte Kairo (fonction pas encore ouverte côté base). Rien à lire pour l'instant.`;
