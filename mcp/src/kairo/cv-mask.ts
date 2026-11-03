/**
 * Ce qui ne sort jamais d'un outil « Mon CV » vers le modèle du client : une note scolaire et une
 * coordonnée (e-mail, téléphone), même écrites dans une ligne du CV ou un message. Mêmes motifs
 * que ce que lit le Jury (`scraper/cv_jury.py` `mask_notes_text`), tenus par le témoin partagé
 * `scraper/tests/fixtures/cvjury/masks.json`. L'app, elle, montre tout en clair à la personne.
 */
import { inline } from "./tiers.js";

export const NOTE_MASK = "[note retirée]";
export const CONTACT_MASK = "[coordonnée retirée]";

const NUM = String.raw`\d{1,2}(?:[.,]\d{1,2})?`;
// Une fraction n'est une note que sur 4, 5, 6, 10, 20 ou 100 (« 42/42 testbenches », « 24/7 » ne le sont pas).
const GRADES: RegExp[] = [
  new RegExp(String.raw`${NUM}\s*/\s*(?:4(?:[.,]0)?|5|6|10|20|100)(?![\d.,]*\d)`, "g"),
  new RegExp(String.raw`\b(?:c?gpa|grades?|notes?|moyenne|average|avg|mention|score)\b\s*[:=]?\s*${NUM}`, "gi"),
  new RegExp(String.raw`${NUM}\s+(?:de\s+|of\s+)?(?:moyenne|average|gpa)\b`, "gi"),
  /\btop\s+\d{1,3}(?:[.,]\d+)?\s*%/gi,
  /\b(?:rank(?:ed)?|classement|class rank)\s*[:#]?\s*\d+(?:\s*\/\s*\d+)?/gi,
  /\bmention\s+(?:tr[eè]s\s+bien|assez\s+bien|bien|passable)\b/gi,
  /\b(?:(?:summa|magna)\s+)?cum\s+laude\b/gi,
  /\bfirst[- ]class(?:\s+honou?rs)?\b|\bupper\s+second\b|\b2:1\b/gi,
  /\bdean'?s\s+list\b|\bwith\s+(?:high\s+)?(?:distinction|honou?rs)\b/gi,
];
const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,6}|\b0\d(?:[ .-]?\d{2}){4}\b/g;
// Une place sans chiffre, pour que les motifs suivants ne relisent pas une note déjà retirée.
const PLACE = "\u0000\u0000";
// biome-ignore lint/suspicious/noControlCharactersInRegex: la place est faite de caractères de contrôle, exprès
const PLACES = /\u0000\u0000/g;

export function maskForModel(text: string): string {
  let out = text;
  for (const pattern of GRADES) out = out.replace(pattern, PLACE);
  return out.replace(CONTACT, CONTACT_MASK).replace(PLACES, NOTE_MASK);
}

/** `inline`, notes et coordonnées retirées : ce qu'un outil « Mon CV » rend de la personne. */
export const shown = (value: unknown, max = 200): string => inline(typeof value === "string" ? maskForModel(value) : value, max);

/** Un texte que la personne ferait écrire depuis Claude ne recopie jamais une marque de masquage. */
export const carriesMask = (text: string): boolean => text.includes(NOTE_MASK) || text.includes(CONTACT_MASK);
