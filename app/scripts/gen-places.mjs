// Génère src/lib/places-data.ts : libellés français des pays (ISO 3166-1 alpha-2) et des
// langues (ISO 639-1), lus dans les données CLDR de Node — rien n'est saisi à la main.
//
//   node scripts/gen-places.mjs
//
// À relancer seulement pour ajouter une langue à LANGUAGES ; les pays suivent la norme.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const regions = new Intl.DisplayNames("fr", { type: "region" });
const shortRegions = new Intl.DisplayNames("fr", { type: "region", style: "short" });
const languageNames = new Intl.DisplayNames("fr", { type: "language" });

// Codes à deux lettres qui ne sont pas des pays : réservations, groupes, pseudo-régions.
const NOT_COUNTRIES = new Set(["AC", "CP", "CQ", "DG", "EA", "EU", "EZ", "IC", "TA", "UN", "QO", "ZZ", "XA", "XB"]);
// Langues proposées : celles que la lecture des annonces reconnaît (scraper/scoring/
// feasibility.py, `_LANGUAGE_LABEL`) et les autres langues de travail courantes.
const LANGUAGES = [
  "ar", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "et", "fa", "fi", "fr", "he", "hi",
  "hr", "hu", "id", "it", "ja", "ko", "lt", "lv", "ms", "nl", "no", "pl", "pt", "ro", "ru", "sk",
  "sl", "sr", "sv", "th", "tr", "uk", "ur", "vi", "zh",
];

const byLabel = (a, b) => a[1].localeCompare(b[1], "fr");
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const countries = [];
for (const a of letters) {
  for (const b of letters) {
    const code = a + b;
    if (NOT_COUNTRIES.has(code)) continue;
    const name = regions.of(code);
    if (!name || name === code) continue;
    // Codes retirés (SU, YU, DD, UK…) : la forme canonique d'une locale les remplace.
    if (new Intl.Locale(`und-${code}`).region !== code) continue;
    // « R.A.S. chinoise de Hong Kong » : le nom court, celui que les annonces écrivent.
    countries.push([code, name.startsWith("R.A.S.") ? shortRegions.of(code) : name]);
  }
}
countries.sort(byLabel);
const languages = LANGUAGES.map((code) => [code, languageNames.of(code)]).sort(byLabel);

const rows = (pairs) => pairs.map(([code, label]) => `  ["${code}", ${JSON.stringify(label)}],`).join("\n");
const out = `// FICHIER GÉNÉRÉ par scripts/gen-places.mjs (données CLDR de Node ${process.versions.node.split(".")[0]}) — ne pas éditer à la main.

/** Pays (ISO 3166-1 alpha-2) et leur nom français, triés par nom. */
export const COUNTRY_ROWS: readonly (readonly [code: string, label: string])[] = [
${rows(countries)}
];

/** Langues de travail (ISO 639-1) et leur nom français, triées par nom. */
export const LANGUAGE_ROWS: readonly (readonly [code: string, label: string])[] = [
${rows(languages)}
];
`;
writeFileSync(fileURLToPath(new URL("../src/lib/places-data.ts", import.meta.url)), out, "utf8");
console.log(`${countries.length} pays, ${languages.length} langues → src/lib/places-data.ts`);
