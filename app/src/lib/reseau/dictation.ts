/**
 * Note vocale de la Capture (02/11) — la règle pure : une phrase dictée s'ajoute au bout de la
 * note, une espace entre deux, sans jamais dépasser la longueur d'une note (6000, comme la route).
 * Ce qui était tapé n'est jamais remplacé. Le bouton : `components/reseau/dictation.tsx`.
 */
export const NOTE_MAX = 6000;

export function appendDictation(note: string, text: string, max: number = NOTE_MAX): string {
  const t = text.trim();
  if (!t) return note;
  const sep = note && !/\s$/.test(note) ? " " : "";
  return (note + sep + t).slice(0, max);
}
