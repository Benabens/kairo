/**
 * Correspondance valeur ↔ options d'une liste : portage EXACT de scraper/apply/profile.py
 * (`normalize`, `variants`, `best_option`) et de `national_number` / `_same` de
 * apply_runner.py. Égalité normalisée, puis mêmes mots ; jamais de sous-chaîne ; plusieurs
 * candidates → aucune.
 */
const STOPWORDS = new Set(["the", "of", "in", "at", "and", "for", "de", "la", "le", "les", "du", "des", "et", "d", "l"]);

/** Accents, casse, ponctuation neutralisés : « École — Fédérale » → « ecole federale ». */
export function normalize(text: unknown): string {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(text: string): string {
  const kept = new Set(normalize(text).split(" ").filter((t) => t && !STOPWORDS.has(t)));
  return [...kept].sort().join(" ");
}

/** La valeur, ses morceaux (« EPFL — Swiss … » → « EPFL », « Swiss … ») et les alias. */
export function variants(value: string, aliases: readonly string[] = []): string[] {
  const out = [String(value)];
  for (const sep of [" — ", " – ", " - ", " / "]) {
    if (String(value).includes(sep)) out.push(...String(value).split(sep).map((p) => p.trim()).filter(Boolean));
  }
  for (const m of String(value).matchAll(/\(([^)]+)\)/g)) out.push(m[1].trim());
  out.push(...aliases.map(String).filter((a) => a.trim()));
  return [...new Set(out.filter(Boolean))];
}

/** Option du formulaire qui correspond à l'une des variantes, sans jamais deviner. */
export function bestOption(options: readonly string[], wanted: readonly string[]): string | null {
  const byNorm = new Map<string, string>();
  for (const o of options) if (!byNorm.has(normalize(o))) byNorm.set(normalize(o), o);
  for (const w of wanted) {
    const n = normalize(w);
    if (n && byNorm.has(n)) return byNorm.get(n)!;
  }
  const byTokens = new Map<string, string[]>();
  for (const o of options) byTokens.set(tokens(o), [...(byTokens.get(tokens(o)) ?? []), o]);
  for (const w of wanted) {
    const t = tokens(w);
    const hits = t ? byTokens.get(t) : undefined;
    if (hits && hits.length === 1) return hits[0];
  }
  return null;
}

/** « +33 7 69 95 30 33 » sans son indicatif « 33 » → « 7 69 95 30 33 » (séparateurs gardés). */
export function nationalNumber(number: string, dial: string): string {
  let rest = number.trimStart().slice(1);
  let left = dial;
  while (left && rest) {
    if (/\d/.test(rest[0])) {
      if (rest[0] !== left[0]) break;
      left = left.slice(1);
    }
    rest = rest.slice(1);
  }
  return rest.replace(/^[ \-.()/]+/, "");
}

/** Indicatif en fin de libellé d'option : « France +33 », « France (+33) ». */
export const DIAL_RX = /\(?\+(\d+)\)?\s*$/;

type Shown = string | string[] | boolean | null | undefined;

/**
 * La page montre-t-elle la valeur voulue ? Casse, accents, ponctuation ignorés ; un
 * téléphone se compare chiffre à chiffre, indicatif compris.
 */
export function sameShown(shown: Shown, wanted: Shown, opts: { phone?: boolean } = {}): boolean {
  if (opts.phone) return String(shown ?? "").replace(/\D/g, "") === String(wanted ?? "").replace(/\D/g, "");
  if (typeof shown === "boolean" || typeof wanted === "boolean") return Boolean(shown) === Boolean(wanted);
  const norm = (v: Shown): string =>
    [...new Set((Array.isArray(v) ? v : [v]).map((x) => normalize(x)).filter(Boolean))].sort().join("\u0000");
  return norm(shown) === norm(wanted);
}
