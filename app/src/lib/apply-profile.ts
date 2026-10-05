/**
 * Profil candidat d'un compte (Candidater dans le cloud, migration 050) — logique pure.
 *
 * Deux parties, deux destins : `ApplyProfileData` (identité, études, liens…) est enregistré
 * en clair dans `apply_profile.data` ; `ApplySensitive` (droit au travail, visa, questions
 * facultatives sur l'égalité des chances) n'existe en base que chiffré
 * (`apply_profile_secret`, lib/sealed.ts). Les deux ont la forme du fichier local de Ben
 * (apply/profile.example.yaml) : l'exécuteur les lit sans savoir d'où ils viennent.
 * Tout ce qui vient du navigateur passe par `cleanProfile` / `cleanSensitive` : clés connues
 * seulement, longueurs bornées, réponses fermées prises dans leurs listes.
 */

export type YesNo = "yes" | "no" | "";

export interface ApplyProfileData {
  identity: { first_name: string; last_name: string; email: string; university_email: string; phone: string; city: string; country: string };
  links: { linkedin: string; github: string; website: string };
  education: { school: string; degree: string; field: string; start_year: number | null; graduation_year: number | null; high_school_year: number | null };
  employment: { current: string };
  spoken_languages: string[];
  availability: { earliest_start: string; relocation: YesNo; onsite: YesNo };
  documents: { cv_general: string };
}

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
/** Réponses proposées, dans la langue des formulaires (elles y sont saisies telles quelles). La première = ne pas répondre. */
export const EEO_OPTIONS: Record<EeoKey, readonly string[]> = {
  gender: ["Decline to self-identify", "Female", "Male"],
  race: [
    "Decline to self-identify",
    "American Indian or Alaska Native",
    "Asian",
    "Black or African American",
    "Hispanic or Latino",
    "Native Hawaiian or Other Pacific Islander",
    "White",
    "Two or More Races",
  ],
  hispanic: ["Decline to self-identify", "Yes", "No"],
  veteran: ["I don't wish to answer", "I am not a protected veteran", "I identify as one or more of the classifications of a protected veteran"],
  disability: ["I do not want to answer", "Yes, I have a disability, or have had one in the past", "No, I do not have a disability and have not had one in the past"],
};

export interface ApplySensitive {
  work_authorization: { visitor_visa_required: YesNo; sponsorship_support: string } & Record<WorkCountry, { authorized: YesNo; sponsorship_required: YesNo }>;
  eeo: Record<EeoKey, string>;
}

/** Nom du CV dans le dossier de l'utilisateur (`apply-documents/<user_id>/cv.pdf`). Un seul, remplacé à chaque dépôt. */
export const CV_NAME = "cv.pdf";
export const CV_MAX_BYTES = 5 * 1024 * 1024;

export const EMPTY_PROFILE: ApplyProfileData = {
  identity: { first_name: "", last_name: "", email: "", university_email: "", phone: "", city: "", country: "" },
  links: { linkedin: "", github: "", website: "" },
  education: { school: "", degree: "", field: "", start_year: null, graduation_year: null, high_school_year: null },
  employment: { current: "" },
  spoken_languages: [],
  availability: { earliest_start: "", relocation: "", onsite: "" },
  documents: { cv_general: "" },
};

export function emptySensitive(): ApplySensitive {
  const blank = () => ({ authorized: "" as YesNo, sponsorship_required: "" as YesNo });
  return {
    work_authorization: { visitor_visa_required: "", sponsorship_support: "", CH: blank(), EU: blank(), GB: blank(), US: blank(), CA: blank() },
    // Par défaut : ne pas répondre. Une réponse à ces questions n'est jamais supposée.
    eeo: Object.fromEntries(EEO_KEYS.map((k) => [k, EEO_OPTIONS[k][0]])) as Record<EeoKey, string>,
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

export function cleanProfile(input: unknown): ApplyProfileData {
  const p = obj(input);
  const [identity, links, education, employment, availability, documents] = ["identity", "links", "education", "employment", "availability", "documents"].map((k) => obj(p[k]));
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
      graduation_year: year(education.graduation_year),
      high_school_year: year(education.high_school_year),
    },
    employment: { current: text(employment.current, 160) },
    spoken_languages: (Array.isArray(p.spoken_languages) ? p.spoken_languages : []).map((l) => text(l, 40)).filter(Boolean).slice(0, 12),
    availability: {
      earliest_start: /^\d{4}-(0[1-9]|1[0-2])$/.test(start) ? start : "",
      relocation: yesNo(availability.relocation),
      onsite: yesNo(availability.onsite),
    },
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
  for (const k of EEO_KEYS) {
    out.eeo[k] = typeof eeo[k] === "string" && EEO_OPTIONS[k].includes(eeo[k] as string) ? (eeo[k] as string) : EEO_OPTIONS[k][0];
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
