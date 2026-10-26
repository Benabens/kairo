/**
 * « Mon CV » adapté — comment une ligne d'entrée se met en page (module pur), commun au PDF
 * (`pdf.ts`, côté serveur) et à l'aperçu de la page (`components/cv/adapt/paper.tsx`) : la même
 * règle des deux côtés, pour que l'aperçu montre ce que le PDF montrera.
 */
import { urlsIn } from "./split";

const MONTH = /\b(?:jan|feb|fév|fev|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|aoû|aou|sep|sept|oct|nov|dec|déc)[a-zé]*\.?\b/i;
const YEAR = /\b(?:19|20)\d\d\b/;
const DATEISH = (s: string): boolean => YEAR.test(s) || /\b(?:present|aujourd'hui|now|en cours|ongoing)\b/i.test(s) || (MONTH.test(s) && s.length <= 30);
const LINKISH = (s: string): boolean => (urlsIn(s).length > 0 && s.split(/\s+/).length <= 2) || /^(?:github|gitlab|linkedin|website|site|demo|paper)$/i.test(s.trim());

/** La première ligne d'une entrée : la partie en gras (l'organisation), le reste, et ce qui va à droite. */
export function entryParts(text: string): { bold: string; rest: string; right: string } {
  const segments = text.split(" · ");
  const right: string[] = [];
  while (segments.length > 1) {
    const last = segments[segments.length - 1].trim();
    if (!(DATEISH(last) || LINKISH(last))) break;
    right.unshift(last);
    segments.pop();
  }
  // Un lieu court juste avant la date l'accompagne à droite (« Remote · Jun – Sep 2024 »).
  const place = segments.length > 1 ? segments[segments.length - 1].trim() : "";
  if (right.length && DATEISH(right[0]) && place && place.length <= 20 && !/[,;()]/.test(place)) {
    right.unshift(place);
    segments.pop();
  }
  const left = segments.join(" · ");
  const label = /^([^,;(—·]{2,40}:)\s/.exec(left);
  if (label) return { bold: label[1], rest: left.slice(label[1].length), right: right.join(" · ") };
  const cuts = [left.indexOf(", "), left.indexOf(" — "), left.indexOf(" ("), left.indexOf("; "), left.indexOf(" · ")].filter((i) => i > 0);
  if (cuts.length === 0) return { bold: left, rest: "", right: right.join(" · ") };
  const at = Math.min(...cuts);
  const end = left[at] === "," || left[at] === ";" ? at + 1 : at;
  return { bold: left.slice(0, end), rest: left.slice(end), right: right.join(" · ") };
}

/**
 * Les deux lignes d'une entrée écrite sur plusieurs : une suite de phrase (minuscule) se recolle à
 * la première ; sinon ce qui suit est la ligne en italique (les technologies).
 */
export function entryLines(text: string): { first: string; second: string } {
  const [first, ...more] = text.split("\n");
  if (more.length === 0) return { first, second: "" };
  return /^\p{Ll}/u.test(more[0].trim()) ? { first: `${first} ${more.join(" ")}`, second: "" } : { first, second: more.join(" ") };
}
