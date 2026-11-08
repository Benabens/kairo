/**
 * Faisabilité côté app (docs/RANKING.md § 2) — fonctions PURES.
 *
 * Ce qu'un compte déclare de sa mobilité, de ses langues et de son niveau d'études corrige
 * la note de chaque offre. Le calcul vit dans le scraper (`scoring/feasibility.py`) : l'app
 * ne fait que saisir ces champs dans le vocabulaire du barème, et demander un recalcul
 * (job `rerank`, migration 100) quand ils changent.
 *
 * - pays : codes ISO-2, ou le groupe `EU` (Union européenne + EEE) ;
 * - langues : codes ISO 639-1 ;
 * - un champ vide éteint sa règle : aucune note ne bouge ;
 * - l'app ne propose que ses listes, mais garde tout code bien formé déjà en base.
 */
import { COUNTRY_ROWS, LANGUAGE_ROWS } from "./places-data";
import type { Profile } from "./types";

export interface Choice {
  code: string;
  label: string;
}

/** Le seul groupe de pays du barème (`geo.EU_EEA`) : trente pays en un choix. */
export const WORK_GROUP: Choice = { code: "EU", label: "Union européenne et EEE" };
export const COUNTRIES: readonly Choice[] = COUNTRY_ROWS.map(([code, label]) => ({ code, label }));
export const LANGUAGES: readonly Choice[] = LANGUAGE_ROWS.map(([code, label]) => ({ code, label }));

/** Les listes telles que les formulaires les proposent : le groupe d'abord, puis les pays. */
export const PLACE_GROUPS = [
  { label: "Groupe de pays", choices: [WORK_GROUP] },
  { label: "Pays", choices: COUNTRIES },
] as const;
export const LANGUAGE_GROUPS = [{ choices: LANGUAGES }] as const;

/** Bornes de la migration 090 (`kairo_profile_feasibility_bounds`). */
export const COUNTRIES_MAX = 80;
export const LANGUAGES_MAX = 30;

const PLACE_LABELS = new Map([[WORK_GROUP.code, WORK_GROUP.label], ...COUNTRY_ROWS]);
const LANGUAGE_LABELS = new Map(LANGUAGE_ROWS);

/** Nom du pays ou du groupe ; un code inconnu s'affiche tel quel (jamais caché). */
export function placeLabel(code: string): string {
  return PLACE_LABELS.get(code) ?? code;
}

export function languageLabel(code: string): string {
  return LANGUAGE_LABELS.get(code) ?? code;
}

/** Forme d'un code, telle que la base la vérifie (migration 090). */
const PLACE_FORMAT = /^[A-Z]{2,3}$/;
const LANGUAGE_FORMAT = /^[a-z]{2,3}$/;
/** Autres écritures du groupe que le barème accepte (`feasibility._GROUPS`) : une seule ici. */
const GROUP_ALIASES = new Set(["UE", "EEA", "EEE"]);

function clean(codes: readonly string[], format: RegExp, fold: (s: string) => string, max: number): string[] {
  const out: string[] = [];
  for (const raw of codes) {
    const code = fold(String(raw).trim());
    if (format.test(code) && !out.includes(code)) out.push(code);
    if (out.length === max) break;
  }
  return out;
}

/**
 * Des codes de pays (ou le groupe), en majuscules, sans doublon, bornés. Un code bien formé
 * que les listes de l'app ne proposent pas (posé en base) est GARDÉ : un enregistrement ne
 * retire jamais en silence ce qu'il n'a pas affiché comme retirable.
 */
export function cleanPlaces(codes: readonly string[]): string[] {
  const fold = (s: string) => (GROUP_ALIASES.has(s.toUpperCase()) ? WORK_GROUP.code : s.toUpperCase());
  return clean(codes, PLACE_FORMAT, fold, COUNTRIES_MAX);
}

export function cleanLanguages(codes: readonly string[]): string[] {
  return clean(codes, LANGUAGE_FORMAT, (s) => s.toLowerCase(), LANGUAGES_MAX);
}

export type PlaceList = "workCountries" | "visaCountries";
export type Places = Pick<Profile, PlaceList>;

/**
 * Ajoute un pays à une liste et le retire de l'autre : on travaille quelque part sans
 * visa OU avec, pas les deux. Code inconnu ou déjà présent : rien ne change.
 */
export function withPlace(places: Places, list: PlaceList, code: string): Places {
  const other: PlaceList = list === "workCountries" ? "visaCountries" : "workCountries";
  const next = { workCountries: places.workCountries, visaCountries: places.visaCountries };
  if (!PLACE_LABELS.has(code) || places[list].includes(code)) return next;
  next[list] = [...places[list], code];
  next[other] = places[other].filter((c) => c !== code);
  return next;
}

export type FeasibilityFields = Pick<Profile, PlaceList | "worldwide" | "languages" | "studyLevel">;

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v) => b.includes(v));
}

/**
 * Vrai si le changement de profil déplace des offres dans le classement : mêmes champs
 * que l'empreinte du barème (`feasibility.version`), qui les trie — l'ordre ne compte pas.
 */
export function feasibilityChanged(prev: FeasibilityFields, next: FeasibilityFields): boolean {
  return (
    prev.studyLevel !== next.studyLevel ||
    prev.worldwide !== next.worldwide ||
    !sameSet(cleanPlaces(prev.workCountries), cleanPlaces(next.workCountries)) ||
    !sameSet(cleanPlaces(prev.visaCountries), cleanPlaces(next.visaCountries)) ||
    !sameSet(cleanLanguages(prev.languages), cleanLanguages(next.languages))
  );
}
