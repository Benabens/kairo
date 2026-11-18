/**
 * Accueil d'un nouveau compte : ses étapes, ce que chacune enregistre, ce qui le rend valide.
 *
 * Tout est facultatif (« Plus tard » à chaque étape) : un champ laissé vide n'éteint que sa
 * propre règle de classement (docs/RANKING.md § 2), et tout se reprend dans Réglages.
 * Chaque étape enregistre son morceau du profil dès « Continuer » (`OnboardingPatch`) : un
 * onglet fermé ne perd rien, l'accueil reprend à l'étape suivante.
 * Fonctions pures : mêmes règles côté écran et côté action serveur.
 */
import { cleanLanguages, cleanPlaces } from "./feasibility";
import { isSpace } from "./constants";
import { isStudyLevel, type Profile, type Space, type StudyLevel } from "./types";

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
): { ok: true; profile: Profile } | { ok: false; errors: OnboardingErrors } {
  const errors: OnboardingErrors = {};
  const headline = input.headline.replace(/\s+/g, " ").trim();
  if (headline.length > 0 && headline.length < HEADLINE_MIN) {
    errors.headline = `Décris ce que tu cherches en une phrase (${HEADLINE_MIN} caractères au moins).`;
  } else if (headline.length > HEADLINE_MAX) {
    errors.headline = `Trop long : ${HEADLINE_MAX} caractères au plus.`;
  }
  // Facultatif comme le reste (décision de Ben du 15/11 : tout se passe) ; un niveau absent
  // éteint seulement la règle « offre réservée à un autre niveau ».
  const studyLevel = input.studyLevel === "" ? null : input.studyLevel;
  if (studyLevel !== null && !isStudyLevel(studyLevel)) errors.studyLevel = "Choisis un niveau dans la liste.";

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
      studyLevel: studyLevel as StudyLevel | null,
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

/* ------------------------------------------------------------------ */
/* Étapes                                                              */
/* ------------------------------------------------------------------ */

/** Les étapes, dans l'ordre ; l'écran de fin (premières offres) vient après. */
export const ONBOARDING_STEPS = ["cv", "parcours", "cherche", "quand", "ou", "entreprises", "connecter"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];
export type OnboardingScreen = OnboardingStep | "fin";

export const STEP_LABELS: Record<OnboardingStep, string> = {
  cv: "Ton CV",
  parcours: "Ton parcours",
  cherche: "Ce que tu cherches",
  quand: "Quand",
  ou: "Où",
  entreprises: "Entreprises",
  connecter: "Connecter",
};

export function isOnboardingScreen(value: unknown): value is OnboardingScreen {
  return value === "fin" || (ONBOARDING_STEPS as readonly unknown[]).includes(value);
}

/** L'écran qui suit (la dernière étape mène à la fin). */
export function nextScreen(step: OnboardingScreen): OnboardingScreen {
  if (step === "fin") return "fin";
  const at = ONBOARDING_STEPS.indexOf(step);
  return ONBOARDING_STEPS[at + 1] ?? "fin";
}

export function previousScreen(step: OnboardingScreen): OnboardingStep | null {
  if (step === "fin") return ONBOARDING_STEPS[ONBOARDING_STEPS.length - 1];
  const at = ONBOARDING_STEPS.indexOf(step);
  return at > 0 ? ONBOARDING_STEPS[at - 1] : null;
}

/**
 * Où reprendre : le cookie dit la dernière étape passée (enregistrée ou passée « plus tard ») ;
 * l'accueil rouvre à la suivante. Cookie absent ou illisible : depuis le début.
 */
export const ONBOARDING_COOKIE = "kairo-onb";

/**
 * Le repère de reprise : la dernière étape passée, les espaces cochés, et le compte à qui il est
 * (début de son identifiant). Un autre compte ouvert dans le même navigateur repart du début ;
 * `account` absent (pas de session : démonstration) : le repère vaut pour tous.
 */
export function onboardingCookie(step: OnboardingStep, spaces: readonly Space[], account = ""): string {
  return `${step}|${spaces.filter(isSpace).join(",")}|${account.slice(0, 8)}`;
}

function resumeParts(cookie: string | undefined, account?: string | null): string[] {
  const parts = (cookie ?? "").split("|");
  if (account != null && (parts[2] ?? "") !== account.slice(0, 8)) return [];
  return parts;
}

export function resumeScreen(cookie: string | undefined, account?: string | null): OnboardingScreen {
  const [last] = resumeParts(cookie, account);
  return isOnboardingScreen(last) ? nextScreen(last) : "cv";
}

/** Les espaces que la personne a cochés à « Ce que tu cherches », relus du même cookie. */
export function resumeSpaces(cookie: string | undefined, account?: string | null): Space[] {
  const raw = resumeParts(cookie, account)[1] ?? "";
  return raw.split(",").filter(isSpace);
}

/* ------------------------------------------------------------------ */
/* Enregistrement d'une étape                                          */
/* ------------------------------------------------------------------ */

/** Ce qu'une étape enregistre : un morceau du profil, au format du formulaire. */
export type OnboardingPatch = Partial<Omit<OnboardingInput, "targets">>;

/** Le profil au format du formulaire (pour y fondre une étape). */
export function inputFromProfile(profile: Profile): OnboardingInput {
  return {
    headline: profile.headline ?? "",
    keywords: profile.keywords,
    locations: profile.locations,
    studyLevel: profile.studyLevel ?? "",
    earliestStart: profile.earliestStart ?? "",
    maxFullTimeMonths: profile.maxFullTimeMonths == null ? "" : String(profile.maxFullTimeMonths),
    workCountries: profile.workCountries,
    visaCountries: profile.visaCountries,
    worldwide: profile.worldwide,
    languages: profile.languages,
    alertEmail: profile.alertEmail,
  };
}

/**
 * Le profil après une étape : le morceau fondu dans l'existant, validé par les mêmes règles
 * que la fin. Ne marque jamais l'accueil comme fini (c'est `finishOnboarding`).
 */
export function applyOnboardingPatch(
  base: Profile,
  patch: OnboardingPatch,
): { ok: true; profile: Profile } | { ok: false; errors: OnboardingErrors } {
  const parsed = parseOnboarding({ ...inputFromProfile(base), ...patch }, base);
  return parsed.ok ? { ok: true, profile: { ...parsed.profile, onboarded: base.onboarded } } : parsed;
}

/* ------------------------------------------------------------------ */
/* La phrase de recherche                                              */
/* ------------------------------------------------------------------ */

const SPACE_NOUN: Record<Space, string> = { stages: "Stage", jobs: "Premier emploi", programmes: "Programme" };
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2027-02 » → « février 2027 ». */
export function monthLabel(value: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : value;
}

function list(items: readonly string[], word: string): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

/**
 * Quand la personne n'a pas écrit sa phrase : la même, composée de SES réponses (rien
 * d'ajouté). Montrée à la fin, modifiable dans Réglages ; vide si les réponses ne suffisent pas.
 */
export function composeHeadline(input: {
  spaces: readonly Space[];
  keywords: readonly string[];
  earliestStart: string;
  maxFullTimeMonths: string;
  locations: readonly string[];
}): string {
  const spaces = input.spaces.filter(isSpace);
  const what = spaces.length ? list(spaces.map((s, i) => (i === 0 ? SPACE_NOUN[s] : SPACE_NOUN[s].toLowerCase())), "ou") : "";
  const parts: string[] = [];
  const domains = input.keywords.slice(0, 4);
  if (what && domains.length) parts.push(`${what} en ${list(domains, "et")}`);
  else if (what) parts.push(what);
  else if (domains.length) parts.push(list(domains, "et"));
  if (input.earliestStart) parts.push(`à partir de ${monthLabel(input.earliestStart)}`);
  if (input.maxFullTimeMonths) parts.push(`${input.maxFullTimeMonths} mois au plus`);
  if (input.locations.length) parts.push(`à ${list(input.locations.slice(0, 4), "ou")}`);
  const sentence = parts.join(", ");
  return sentence.length >= HEADLINE_MIN ? `${sentence}.`.slice(0, HEADLINE_MAX) : "";
}
