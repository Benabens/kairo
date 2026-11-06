import { ilikePattern, likeContains } from "./search-words.js";

/**
 * Résolution du filtre « pays ». `location` est en texte libre et hétérogène (« Baar, Zug,
 * Switzerland », « Zürich, ZH, CH », « Zurich, CH », « Zurich », « Switzerland, Zurich »,
 * « London, Paris, Wrocław, Zurich, Dubai »…) : un `ilike` brut sur un code à deux lettres
 * remonte des faux positifs (« CH » dans « Czech », dans « Clichy »). Une entrée reconnue (FR/EN/
 * local, code ISO, insensible à la casse et aux accents) se résout vers un pays canonique avec
 * deux motifs de recherche :
 *  - un préfiltre large côté Supabase (`.or()` de plusieurs `ilike`, un par nom/ville/code) ;
 *  - une vérification fine côté serveur (frontière de mot sur le texte sans accents) qui élimine
 *    les faux positifs qu'un simple `ilike` ne peut pas distinguer.
 * Une entrée non reconnue rend `null` : l'appelant garde alors son repli `ilike` actuel (ville ou
 * texte libre continuent de marcher tels quels).
 */

interface CountrySpec {
  name: string;
  /** Formes reconnues en entrée (déjà repliées — cf. `fold`) : noms FR/EN/local, codes ISO. */
  aliases: string[];
  /** Motifs cherchés dans `location` (déjà repliés) : noms + codes ISO + villes principales. */
  patterns: string[];
}

const COUNTRIES: CountrySpec[] = [
  {
    name: "Suisse",
    aliases: ["suisse", "switzerland", "schweiz", "svizzera", "ch", "che"],
    patterns: [
      "suisse",
      "switzerland",
      "schweiz",
      "svizzera",
      "ch",
      "che",
      "zurich",
      "geneve",
      "geneva",
      "lausanne",
      "bale",
      "basel",
      "bern",
      "berne",
      "zoug",
      "zug",
      "lugano",
      "baden",
      "winterthur",
      "winterthour",
      "lucerne",
      "luzern",
      "saint-gall",
      "st gallen",
      "sankt gallen",
      "neuchatel",
      "fribourg",
      "freiburg",
      "bienne",
      "biel",
      "dubendorf",
      "baar",
      "muttenz",
      "alpnach",
    ],
  },
  {
    name: "France",
    aliases: ["france", "fr", "fra"],
    patterns: [
      "france",
      "fr",
      "fra",
      "paris",
      "lyon",
      "marseille",
      "toulouse",
      "nantes",
      "bordeaux",
      "lille",
      "strasbourg",
      "rennes",
      "grenoble",
      "nice",
    ],
  },
  {
    name: "Royaume-Uni",
    aliases: ["royaume-uni", "royaume uni", "united kingdom", "uk", "gb", "gbr", "angleterre", "england", "britain", "great britain"],
    patterns: [
      "united kingdom",
      "uk",
      "gb",
      "gbr",
      "angleterre",
      "england",
      "britain",
      "london",
      "londres",
      "manchester",
      "birmingham",
      "edinburgh",
      "edimbourg",
      "glasgow",
      "bristol",
      "leeds",
      "cambridge",
      "oxford",
      "belfast",
    ],
  },
  {
    name: "Pays-Bas",
    aliases: ["pays-bas", "pays bas", "netherlands", "nl", "nld", "holland", "hollande"],
    patterns: [
      "netherlands",
      "nl",
      "nld",
      "holland",
      "hollande",
      "amsterdam",
      "rotterdam",
      "the hague",
      "la haye",
      "den haag",
      "utrecht",
      "eindhoven",
      "delft",
      "leiden",
    ],
  },
  {
    name: "Allemagne",
    aliases: ["allemagne", "germany", "deutschland", "de", "deu", "ger"],
    patterns: [
      "allemagne",
      "germany",
      "deutschland",
      "de",
      "deu",
      "ger",
      "berlin",
      "munich",
      "munchen",
      "frankfurt",
      "francfort",
      "hamburg",
      "hambourg",
      "cologne",
      "koln",
      "stuttgart",
      "dusseldorf",
    ],
  },
  {
    name: "Irlande",
    aliases: ["irlande", "ireland", "eire", "ie", "irl"],
    patterns: ["irlande", "ireland", "eire", "ie", "irl", "dublin", "cork", "galway", "limerick"],
  },
  {
    name: "Danemark",
    aliases: ["danemark", "denmark", "danmark", "dk", "dnk"],
    patterns: ["danemark", "denmark", "danmark", "dk", "dnk", "copenhagen", "copenhague", "kobenhavn", "aarhus", "odense"],
  },
  {
    name: "Pologne",
    aliases: ["pologne", "poland", "polska", "pl", "pol"],
    patterns: [
      "pologne",
      "poland",
      "polska",
      "pl",
      "pol",
      "warsaw",
      "warszawa",
      "varsovie",
      "krakow",
      "cracovie",
      "wroclaw",
      "gdansk",
      "poznan",
    ],
  },
  {
    name: "Tchéquie",
    aliases: ["tchequie", "tcheque", "czechia", "czech republic", "republique tcheque", "cz", "cze"],
    patterns: ["czechia", "czech", "tcheque", "cz", "cze", "prague", "praha", "brno", "ostrava"],
  },
  {
    name: "États-Unis",
    aliases: ["etats-unis", "etats unis", "united states", "usa", "us", "america", "amerique"],
    patterns: [
      "united states",
      "usa",
      "us",
      "america",
      "amerique",
      "new york",
      "san francisco",
      "los angeles",
      "chicago",
      "boston",
      "seattle",
      "austin",
      "washington",
    ],
  },
  {
    name: "Singapour",
    aliases: ["singapour", "singapore", "sg", "sgp"],
    patterns: ["singapour", "singapore", "sg", "sgp"],
  },
  {
    name: "Hong Kong",
    aliases: ["hong kong", "hongkong", "hk", "hkg"],
    patterns: ["hong kong", "hongkong", "hk", "hkg"],
  },
];

/** Minuscules, sans accents, sans points (« St. Gallen » → « st gallen »). */
function fold(s: string): string {
  return s
    .replace(/[łŁ]/g, "l")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/\./g, "")
    .toLowerCase()
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildMatcher(patterns: string[]): RegExp {
  const alternation = patterns.map(escapeRegex).join("|");
  return new RegExp(`\\b(?:${alternation})\\b`, "i");
}

const ALIASES = new Map<string, CountrySpec>();
const MATCHERS = new Map<CountrySpec, RegExp>();
for (const country of COUNTRIES) {
  for (const alias of country.aliases) ALIASES.set(alias, country);
  MATCHERS.set(country, buildMatcher(country.patterns));
}

export interface CountryFilter {
  name: string;
  /** Expression prête pour `.or()` : préfiltre large, un `ilike` par motif. */
  orExpr: string;
  /** Le même préfiltre en motifs ILIKE bruts (`%motif%`, jokers échappés), pour une fonction SQL. */
  likes: string[];
  /** Vérification fine sur un `location` brut — frontière de mot, accents et casse ignorés. */
  matches(location: string): boolean;
}

/** Résout une entrée « pays » (FR/EN/code ISO) vers son filtre — `null` si non reconnue. */
export function resolveCountry(input: string): CountryFilter | null {
  const country = ALIASES.get(fold(input));
  if (!country) return null;
  const re = MATCHERS.get(country) as RegExp;
  return {
    name: country.name,
    orExpr: country.patterns.map((p) => `location.ilike.${ilikePattern(p)}`).join(","),
    likes: country.patterns.map((p) => likeContains(p)),
    matches: (location: string) => re.test(fold(location)),
  };
}
