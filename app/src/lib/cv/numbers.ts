/**
 * « Mon CV » — un nombre vient toujours d'une source (module pur).
 *
 * Copie de `added` de scraper/apply/figures.py (le worker l'applique avant d'enregistrer une
 * proposition) ; l'écran la rejoue quand la personne a changé une ligne depuis. Les deux suivent
 * le même témoin : scraper/tests/fixtures/cvprep/numbers.json.
 *
 * Un nombre collé à des lettres est un nom (« CS-233 », « x86 ») ; « 37k », « 37,000 » et
 * « 37000 » sont le même nombre.
 */

// Milliers séparés par virgule, apostrophe, espace fine insécable ou insécable (pas une espace simple).
const NUMBER = /(?<![A-Za-z\d_.-])(\d{1,3}(?:[,'  ]\d{3})+|\d+)(?:[.,](\d+))?(?:(k|m|bn)\b|([%+]))?/gi;
const SCALE: Record<string, number> = { k: 1e3, m: 1e6, bn: 1e9 };

function value(m: RegExpMatchArray): string {
  const whole = m[1].replace(/\D/g, "");
  let n = Number(m[2] ? `${whole}.${m[2]}` : whole);
  n *= SCALE[(m[3] ?? "").toLowerCase()] ?? 1;
  return String(n); // « 37000 », « 5.5 » : comme str() en Python après int() d'un entier
}

function values(texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(NUMBER)) out.add(value(m));
  return out;
}

/** Les nombres de `text`, comme il les écrit, qu'aucune source ne contient — dans l'ordre, sans doublon. */
export function addedNumbers(text: string, ...known: string[]): string[] {
  const allowed = values(known);
  const out: string[] = [];
  for (const m of (text ?? "").matchAll(NUMBER)) {
    if (!allowed.has(value(m)) && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}
