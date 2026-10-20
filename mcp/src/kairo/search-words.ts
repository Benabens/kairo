/**
 * Port de `app/src/lib/search.ts` (découpage des mots) et de l'échappement ilike de
 * `app/src/lib/data.ts` (`ilikePattern`) : même règle de recherche que le ⌘K de l'app,
 * pour que `chercher` dise la même chose.
 */

const MAX_WORDS = 5;

export function searchWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
}

/** Échappe `% _ \ "` pour un motif ilike sûr (un mot saisi ne peut pas injecter un joker PostgREST). */
export function ilikePattern(word: string): string {
  const escaped = word.replace(/[\\%_]/g, (c) => `\\${c}`);
  const quoted = escaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"%${quoted}%"`;
}

/** Motif `%…%` pour un `.ilike(colonne, …)` direct (hors `.or()`) : échappe juste les jokers LIKE. */
export function likeContains(word: string): string {
  return `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
