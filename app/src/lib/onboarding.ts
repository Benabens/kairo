/**
 * Accueil d'un nouveau compte : ce que le formulaire demande, et ce qui le rend valide.
 *
 * Le profil de recherche est le minimum sans lequel la notation n'a pas de sens : une
 * niveau d'études (pour signaler les offres réservées à un autre niveau). Le reste affine
 * le classement et se complète dans Réglages.
 * Fonctions pures : mêmes règles côté formulaire et côté action serveur.
 */
import { cleanLanguages, cleanPlaces } from "./feasibility";
import { isStudyLevel, type Profile, type StudyLevel } from "./types";

export const STUDY_LEVEL_LABELS: Record<StudyLevel, string> = {
  highschool: "Lycée",
  bsc: "Bachelor ou licence",
  bsc_final: "Dernière année de bachelor ou de licence",
  msc: "Master",
  phd: "Doctorat",
};

export const HEADLINE_MIN = 20;
export const HEADLINE_MAX = 600;
export const TAGS_MAX = 40;
const TAG_MAX_LENGTH = 60;

export interface OnboardingInput {
  headline: string;
  keywords: string[];
  locations: string[];
  studyLevel: string;
  /** « AAAA-MM » (champ mois du navigateur) ou vide. */
  earliestStart: string;
  /** Nombre de mois, en texte (champ numérique) ou vide. */
  maxFullTimeMonths: string;
  /** Pays sans visa, pays avec visa, langues de travail : codes, tous facultatifs. */
  workCountries: string[];
  visaCountries: string[];
  worldwide: boolean;
  languages: string[];
  /** La personne a coché « Recevoir l'e-mail du jour » (décochée par défaut). */
  alertEmail: boolean;
  /** Entreprises cibles (175), telles que le formulaire les envoie (JSON lu) ; facultatif. */
  targets?: unknown;
}

export type OnboardingField = "headline" | "keywords" | "locations" | "studyLevel" | "earliestStart" | "maxFullTimeMonths";
export type OnboardingErrors = Partial<Record<OnboardingField, string>>;

/** Étiquettes saisies : espaces compactés, doublons (sans casse) retirés, bornées. */
export function cleanTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, " ").trim().slice(0, TAG_MAX_LENGTH);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length === TAGS_MAX) break;
  }
  return out;
}

/** Le profil à enregistrer, ou l'erreur de chaque champ à corriger. */
export function parseOnboarding(
  input: OnboardingInput,
  base: Profile,
  /** « Plus tard » : rien n'est exigé, le niveau d'études reste vide (à compléter dans Réglages). */
  options: { later?: boolean } = {},
): { ok: true; profile: Profile } | { ok: false; errors: OnboardingErrors } {
  const errors: OnboardingErrors = {};
  const headline = input.headline.replace(/\s+/g, " ").trim();
  if (headline.length > 0 && headline.length < HEADLINE_MIN) {
    errors.headline = `Décris ce que tu cherches en une phrase (${HEADLINE_MIN} caractères au moins).`;
  } else if (headline.length > HEADLINE_MAX) {
    errors.headline = `Trop long : ${HEADLINE_MAX} caractères au plus.`;
  }
  const later = options.later === true;
  if (!later && !isStudyLevel(input.studyLevel)) errors.studyLevel = "Choisis ton niveau d'études.";

  const start = input.earliestStart.trim();
  if (start !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) {
    errors.earliestStart = "Indique un mois et une année, ou laisse vide.";
  }
  const monthsText = input.maxFullTimeMonths.trim();
  const months = monthsText === "" ? null : Number(monthsText);
  if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 24)) {
    errors.maxFullTimeMonths = "Entre 1 et 24 mois, ou laisse vide.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  // Facultatifs et jamais en erreur : la saisie vient de listes fermées. Vides, ils
  // n'éteignent rien d'autre que leur propre règle (docs/RANKING.md § 2).
  const workCountries = cleanPlaces(input.workCountries);
  return {
    ok: true,
    profile: {
      ...base,
      headline,
      keywords: cleanTags(input.keywords),
      locations: cleanTags(input.locations),
      studyLevel: isStudyLevel(input.studyLevel) ? (input.studyLevel as StudyLevel) : null,
      earliestStart: start === "" ? null : start,
      maxFullTimeMonths: months,
      workCountries,
      visaCountries: cleanPlaces(input.visaCountries).filter((code) => !workCountries.includes(code)),
      worldwide: input.worldwide === true,
      languages: cleanLanguages(input.languages),
      alertEmail: input.alertEmail === true,
      onboarded: true,
    },
  };
}
