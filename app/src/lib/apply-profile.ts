/**
 * Profil candidat d'un compte (Candidater dans le cloud, migration 050) — logique pure.
 *
 * Deux parties, deux destins : `ApplyProfileData` (identité, études, liens…) est enregistré
 * en clair dans `apply_profile.data` ; `ApplySensitive` (droit au travail, visa, questions
 * de diversité) n'existe en base que chiffré (`apply_profile_secret`, lib/sealed.ts). Les
 * deux ont la forme du fichier local de Ben (apply/profile.example.yaml) : l'exécuteur les
 * lit sans savoir d'où ils viennent.
 * Tout ce qui vient du navigateur passe par `cleanProfile` / `cleanSensitive` : clés connues
 * seulement, longueurs bornées, réponses fermées prises dans leurs listes.
 *
 * Décision de Ben du 13/10 (premier vrai envoi) : le copilote ne devine plus un fait sur la
 * personne. Ce que ce profil ne dit pas lui est demandé ; rien n'y est supposé — ni un mois,
 * ni un « ne pas répondre » aux questions de diversité.
 */

export type YesNo = "yes" | "no" | "";

export interface ApplyProfileData {
  identity: { first_name: string; last_name: string; email: string; university_email: string; phone: string; city: string; country: string };
  links: { linkedin: string; github: string; website: string };
  education: {
    school: string; degree: string; field: string;
    start_year: number | null; /** Mois de début des études (1 à 12). */ start_month: number | null;
    graduation_year: number | null; /** Mois prévu du diplôme (1 à 12). */ graduation_month: number | null;
    high_school: string; high_school_country: string; high_school_year: number | null;
  };
  employment: { current: string };
  spoken_languages: string[];
  /** `semester_end` / `next_semester_start` : fin du semestre en cours et reprise des cours (AAAA-MM-JJ) — questions de stage d'été. */
  availability: { earliest_start: string; relocation: YesNo; onsite: YesNo; semester_end: string; next_semester_start: string };
  /** Ce qu'elle répond de la même façon d'une candidature à l'autre : sa source habituelle, un proche chez l'employeur. */
  application: { heard_from: string; relative_at_employer: YesNo };
  documents: { cv_general: string };
}

export const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"] as const;

export const WORK_COUNTRIES = ["CH", "EU", "GB", "US", "CA"] as const;
export type WorkCountry = (typeof WORK_COUNTRIES)[number];
export const WORK_COUNTRY_LABELS: Record<WorkCountry, string> = {
  CH: "Suisse",
  EU: "Union européenne",
  GB: "Royaume-Uni",
  US: "États-Unis",
  CA: "Canada",
};

export const EEO_KEYS = ["gender", "race", "hispanic", "veteran", "disability"] as const;
export type EeoKey = (typeof EEO_KEYS)[number];
export const EEO_LABELS: Record<EeoKey, string> = {
  gender: "Genre",
  race: "Origine ethnique",
  hispanic: "Hispanique ou latino",
  veteran: "Ancien combattant (États-Unis)",
  disability: "Handicap",
};
/**
 * « Ne pas répondre », pour chaque question : une réponse comme une autre, que la personne
 * CHOISIT (décision du 13/10) — jamais un défaut. Le copilote la traduit dans la façon de ne
 * pas répondre que propose chaque formulaire.
 */
export const EEO_DECLINE: Record<EeoKey, string> = {
  gender: "Decline to self-identify",
  race: "Decline to self-identify",
  hispanic: "Decline to self-identify",
  veteran: "I don't wish to answer",
  disability: "I do not want to answer",
};
/** Réponses proposées, dans la langue des formulaires (le copilote retrouve la même sous d'autres mots : « Male » / « Man »). */
export const EEO_OPTIONS: Record<EeoKey, readonly string[]> = {
  gender: ["Male", "Female", "Non-binary", EEO_DECLINE.gender],
  race: [
    "American Indian or Alaska Native",
    "Asian",
    "Black or African American",
    "Hispanic or Latino",
    "Native Hawaiian or Other Pacific Islander",
    "White",
    "Two or More Races",
    EEO_DECLINE.race,
  ],
  hispanic: ["Yes", "No", EEO_DECLINE.hispanic],
  veteran: ["I am not a protected veteran", "I identify as one or more of the classifications of a protected veteran", EEO_DECLINE.veteran],
  disability: ["Yes, I have a disability, or have had one in the past", "No, I do not have a disability and have not had one in the past", EEO_DECLINE.disability],
};

export interface ApplySensitive {
  work_authorization: { visitor_visa_required: YesNo; sponsorship_support: string } & Record<WorkCountry, { authorized: YesNo; sponsorship_required: YesNo }>;
  /** Sa réponse à chaque question de diversité ; vide : pas (encore) choisie — la question lui sera posée. */
  eeo: Record<EeoKey, string>;
  /**
   * Ces réponses ont été CHOISIES (miroir : `EEO_EXPLICIT`, scraper/apply/cloud.py). Un chiffré
   * d'avant le 13/10 ne porte pas cette marque : Réglages y écrivait « ne pas répondre »
   * d'office, et ce refus-là n'est la réponse de personne.
   */
  eeo_explicit: true;
}

/** Nom du CV dans le dossier de l'utilisateur (`apply-documents/<user_id>/cv.pdf`). Un seul, remplacé à chaque dépôt. */
export const CV_NAME = "cv.pdf";
export const CV_MAX_BYTES = 5 * 1024 * 1024;

export const EMPTY_PROFILE: ApplyProfileData = {
  identity: { first_name: "", last_name: "", email: "", university_email: "", phone: "", city: "", country: "" },
  links: { linkedin: "", github: "", website: "" },
  education: { school: "", degree: "", field: "", start_year: null, start_month: null, graduation_year: null, graduation_month: null, high_school: "", high_school_country: "", high_school_year: null },
  employment: { current: "" },
  spoken_languages: [],
  availability: { earliest_start: "", relocation: "", onsite: "", semester_end: "", next_semester_start: "" },
  application: { heard_from: "", relative_at_employer: "" },
  documents: { cv_general: "" },
};

export function emptySensitive(): ApplySensitive {
  const blank = () => ({ authorized: "" as YesNo, sponsorship_required: "" as YesNo });
  return {
    work_authorization: { visitor_visa_required: "", sponsorship_support: "", CH: blank(), EU: blank(), GB: blank(), US: blank(), CA: blank() },
    // Rien n'est choisi : ni une réponse, ni un refus. Chaque question lui sera posée.
    eeo: Object.fromEntries(EEO_KEYS.map((k) => [k, ""])) as Record<EeoKey, string>,
    eeo_explicit: true,
  };
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
}
function year(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1950 && n <= 2100 ? n : null;
}
function yesNo(value: unknown): YesNo {
  return value === "yes" || value === "no" ? value : "";
}
function month(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,2}$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
}
/** Une date du calendrier, AAAA-MM-JJ (celle d'un champ `date`) ; sinon rien. */
function day(value: unknown): string {
  const raw = text(value, 10);
  const at = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!at) return "";
  const date = new Date(Date.UTC(Number(at[1]), Number(at[2]) - 1, Number(at[3])));
  return date.getUTCFullYear() === Number(at[1]) && date.getUTCMonth() === Number(at[2]) - 1 && date.getUTCDate() === Number(at[3]) ? raw : "";
}

export function cleanProfile(input: unknown): ApplyProfileData {
  const p = obj(input);
  const [identity, links, education, employment, availability, application, documents] = ["identity", "links", "education", "employment", "availability", "application", "documents"].map((k) => obj(p[k]));
  const country = text(identity.country, 2).toUpperCase();
  const start = text(availability.earliest_start, 7);
  return {
    identity: {
      first_name: text(identity.first_name, 80),
      last_name: text(identity.last_name, 80),
      email: text(identity.email, 160),
      university_email: text(identity.university_email, 160),
      phone: text(identity.phone, 32),
      city: text(identity.city, 80),
      country: /^[A-Z]{2}$/.test(country) ? country : "",
    },
    links: { linkedin: text(links.linkedin), github: text(links.github), website: text(links.website) },
    education: {
      school: text(education.school, 160),
      degree: text(education.degree, 120),
      field: text(education.field, 120),
      start_year: year(education.start_year),
      start_month: month(education.start_month),
      graduation_year: year(education.graduation_year),
      graduation_month: month(education.graduation_month),
      high_school: text(education.high_school, 160),
      high_school_country: text(education.high_school_country, 80),
      high_school_year: year(education.high_school_year),
    },
    employment: { current: text(employment.current, 160) },
    spoken_languages: (Array.isArray(p.spoken_languages) ? p.spoken_languages : []).map((l) => text(l, 40)).filter(Boolean).slice(0, 12),
    availability: {
      earliest_start: /^\d{4}-(0[1-9]|1[0-2])$/.test(start) ? start : "",
      relocation: yesNo(availability.relocation),
      onsite: yesNo(availability.onsite),
      semester_end: day(availability.semester_end),
      next_semester_start: day(availability.next_semester_start),
    },
    application: { heard_from: text(application.heard_from, 120), relative_at_employer: yesNo(application.relative_at_employer) },
    // Le CV n'a qu'un nom possible : aucun chemin ne vient du navigateur.
    documents: { cv_general: documents.cv_general === CV_NAME ? CV_NAME : "" },
  };
}

export function cleanSensitive(input: unknown): ApplySensitive {
  const s = obj(input);
  const wa = obj(s.work_authorization);
  const eeo = obj(s.eeo);
  const out = emptySensitive();
  out.work_authorization.visitor_visa_required = yesNo(wa.visitor_visa_required);
  out.work_authorization.sponsorship_support = text(wa.sponsorship_support, 500);
  for (const c of WORK_COUNTRIES) {
    const entry = obj(wa[c]);
    out.work_authorization[c] = { authorized: yesNo(entry.authorized), sponsorship_required: yesNo(entry.sponsorship_required) };
  }
  // Un refus enregistré avant le 13/10 (sans la marque) a été écrit d'office : pas sa réponse.
  const explicit = s.eeo_explicit === true;
  for (const k of EEO_KEYS) {
    const value = typeof eeo[k] === "string" && EEO_OPTIONS[k].includes(eeo[k] as string) ? (eeo[k] as string) : "";
    out.eeo[k] = !explicit && value === EEO_DECLINE[k] ? "" : value;
  }
  return out;
}

/** Ce qui manque pour qu'un dossier puisse être préparé (libellés à afficher, vide = prêt). */
export function profileGaps(p: ApplyProfileData): string[] {
  const gaps: string[] = [];
  if (!p.identity.first_name) gaps.push("prénom");
  if (!p.identity.last_name) gaps.push("nom");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.identity.email)) gaps.push("e-mail");
  if (!p.documents.cv_general) gaps.push("CV");
  return gaps;
}

/** Un PDF, vraiment : type déclaré, taille, et les 5 premiers octets (`%PDF-`). */
export function cvProblem(file: { type: string; size: number }, head: Uint8Array): string | null {
  if (file.size > CV_MAX_BYTES) return "Ce fichier dépasse 5 Mo.";
  const magic = String.fromCharCode(...head.slice(0, 5));
  if (file.type !== "application/pdf" || magic !== "%PDF-") return "Dépose ton CV au format PDF.";
  return null;
}
