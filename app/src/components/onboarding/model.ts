/**
 * Accueil : les réponses tenues par l'écran, ce que chaque étape en enregistre, et ce qui est
 * proposé (suggestions de domaines, de villes, de mois). Pur.
 */
import { composeHeadline, type OnboardingPatch, type OnboardingStep } from "@/lib/onboarding";
import type { CompanyTarget } from "@/lib/targets";
import type { Places } from "@/lib/feasibility";
import type { Profile, Space } from "@/lib/types";

export interface Answers {
  spaces: Space[];
  keywords: string[];
  headline: string;
  studyLevel: string;
  languages: string[];
  earliestStart: string;
  maxFullTimeMonths: string;
  locations: string[];
  worldwide: boolean;
  places: Places;
  targets: CompanyTarget[];
  alertEmail: boolean;
}

export function answersFrom(profile: Profile, spaces: Space[], targets: CompanyTarget[]): Answers {
  return {
    spaces,
    keywords: profile.keywords,
    headline: profile.headline ?? "",
    studyLevel: profile.studyLevel ?? "",
    languages: profile.languages,
    earliestStart: profile.earliestStart ?? "",
    maxFullTimeMonths: profile.maxFullTimeMonths == null ? "" : String(profile.maxFullTimeMonths),
    locations: profile.locations,
    worldwide: profile.worldwide,
    places: { workCountries: profile.workCountries, visaCountries: profile.visaCountries },
    targets,
    alertEmail: profile.alertEmail,
  };
}

/** La phrase qui sera retenue : celle de la personne, sinon celle composée de ses réponses. */
export function headlineOf(a: Answers): string {
  return a.headline.trim() || composeHeadline({ spaces: a.spaces, keywords: domainsFirst(a.keywords), earliestStart: "", maxFullTimeMonths: "", locations: [] });
}

/** Les domaines choisis d'abord, puis ce qui vient du CV (Python, Git…). */
export function domainsFirst(keywords: readonly string[]): string[] {
  return [...keywords].sort((x, y) => Number(!DOMAIN_SUGGESTIONS.includes(x)) - Number(!DOMAIN_SUGGESTIONS.includes(y)));
}

/** Ce que « Continuer » enregistre à chaque étape (« Plus tard » n'enregistre rien). */
export function patchFor(step: OnboardingStep, a: Answers): OnboardingPatch {
  switch (step) {
    case "cv":
    case "parcours":
      return { studyLevel: a.studyLevel, languages: a.languages, keywords: a.keywords };
    case "cherche":
      return { keywords: a.keywords, headline: headlineOf(a) };
    case "quand":
      return { earliestStart: a.earliestStart, maxFullTimeMonths: a.maxFullTimeMonths };
    case "ou":
      return { locations: a.locations, worldwide: a.worldwide, workCountries: a.places.workCountries, visaCountries: a.places.visaCountries };
    case "connecter":
      return { alertEmail: a.alertEmail };
    case "entreprises":
      return {};
  }
}

/** Une étape a-t-elle une réponse (pour la liste « ton profil » et l'aperçu) ? */
export function answered(step: OnboardingStep, a: Answers, cvStored: boolean): boolean {
  switch (step) {
    case "cv":
      return cvStored;
    case "parcours":
      return a.studyLevel !== "" || a.languages.length > 0;
    case "cherche":
      return a.spaces.length > 0 || a.keywords.length > 0 || a.headline.trim() !== "";
    case "quand":
      return a.earliestStart !== "" || a.maxFullTimeMonths !== "";
    case "ou":
      return a.locations.length > 0 || a.worldwide || a.places.workCountries.length > 0 || a.places.visaCountries.length > 0;
    case "entreprises":
      return a.targets.length > 0;
    case "connecter":
      return false;
  }
}

export const SPACE_CHOICES: { id: Space; label: string; help: string }[] = [
  { id: "stages", label: "Un stage", help: "Été, semestre, année de césure." },
  { id: "jobs", label: "Un premier emploi", help: "CDI, poste de jeune diplômé." },
  { id: "programmes", label: "Un programme", help: "Labo de recherche, bourse, programme d'excellence, hackathon." },
];

/** Domaines proposés d'office (des mots que la notation lit) ; on en ajoute d'autres librement. */
export const DOMAIN_SUGGESTIONS = [
  "Software engineering",
  "Machine learning",
  "Data science",
  "Recherche",
  "Quant / trading",
  "Finance",
  "Systèmes embarqués",
  "Cybersécurité",
  "Robotique",
  "Produit",
  "Conseil",
  "Télécoms et réseaux",
];

export const CITY_SUGGESTIONS = ["Lausanne", "Genève", "Zurich", "Paris", "Londres", "Berlin", "Munich", "Amsterdam", "New York", "San Francisco"];

export const COMMON_LANGUAGES = ["fr", "en", "de", "it", "es"];

export const DURATION_CHOICES: { value: string; label: string }[] = [
  { value: "2", label: "2 mois" },
  { value: "3", label: "3 mois" },
  { value: "4", label: "4 mois" },
  { value: "6", label: "6 mois" },
  { value: "12", label: "1 an" },
  { value: "", label: "Peu importe" },
];

const MONTH_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Les douze prochains mois, à partir du mois prochain : « AAAA-MM » et leur libellé court. */
export function upcomingMonths(now: Date, count = 12): { value: string; label: string; year: number }[] {
  const out: { value: string; label: string; year: number }[] = [];
  for (let i = 1; i <= count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    out.push({ value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: MONTH_SHORT[d.getMonth()], year: d.getFullYear() });
  }
  return out;
}

/** Ajoute sans doublon (casse ignorée), sans jamais rien remplacer. */
export function union(base: readonly string[], more: readonly string[]): string[] {
  const seen = new Set(base.map((s) => s.toLowerCase()));
  const out = [...base];
  for (const item of more) {
    if (!seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      out.push(item);
    }
  }
  return out;
}

export function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** « anglais » → « Anglais » : une étiquette ou une réponse seule prend la majuscule. */
export function upperFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
