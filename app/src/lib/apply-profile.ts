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
  /** Ses langages de programmation, dans ses mots : sur une question à choix multiple, tout ce qui correspond est coché. */
  skills: { programming_languages: string[] };
  education: {
    school: string; degree: string; field: string;
    /** Les autres noms de sa discipline, du préféré au moins préféré : le copilote n'en choisit jamais une voisine à sa place. */
    field_aliases: string[];
    start_year: number | null; /** Mois de début des études (1 à 12). */ start_month: number | null;
    graduation_year: number | null; /** Mois prévu du diplôme (1 à 12). */ graduation_month: number | null;
    high_school: string; high_school_country: string; high_school_year: number | null;
    /** Sa moyenne telle qu'elle la donne, avec son échelle (« 5.2 / 6 »). */
    gpa: string;
    /** SES tables de conversion : sans elles, jamais de mention britannique ni de pourcentage. */
    gpa_tables: GradeTable[];
  };
  employment: { current: string };
  spoken_languages: string[];
  /** Les mots qui désignent les postes qu'elle préfère, dans l'ordre (« quant », « software »). */
  role_preference: string[];
  /** Ses travaux de recherche, dans son ordre : le copilote les cite tels quels, avec leur statut (scraper/apply/research.py). */
  research: ResearchItem[];
  /** `semester_end` / `next_semester_start` : fin du semestre en cours et reprise des cours (AAAA-MM-JJ) — questions de stage d'été. */
  availability: { earliest_start: string; relocation: YesNo; onsite: YesNo; semester_end: string; next_semester_start: string };
  /** Ce qu'elle répond de la même façon d'une candidature à l'autre : sa source habituelle, un proche chez l'employeur. */
  application: { heard_from: string; relative_at_employer: YesNo };
  documents: { cv_general: string };
}

/** Le type d'un travail de recherche (miroir : `KINDS`, scraper/apply/research.py). */
export const RESEARCH_KINDS = ["paper", "preprint", "workshop", "poster", "report", "thesis"] as const;
export type ResearchKind = (typeof RESEARCH_KINDS)[number];
export const RESEARCH_KIND_LABELS: Record<ResearchKind, string> = {
  paper: "Article (conférence ou revue)",
  preprint: "Prépublication (arXiv…)",
  workshop: "Article de workshop",
  poster: "Poster",
  report: "Rapport de projet de recherche",
  thesis: "Mémoire ou thèse",
};
/** Où en est un travail (miroir : `STATUSES`). Vide : non dit — le copilote n'en écrit aucun. */
export const RESEARCH_STATUSES = ["published", "accepted", "submitted", "in_preparation"] as const;
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number];
export const RESEARCH_STATUS_LABELS: Record<ResearchStatus, string> = {
  published: "Publié ou en ligne",
  accepted: "Accepté",
  submitted: "Soumis",
  in_preparation: "En préparation",
};
/**
 * Un travail de recherche tel qu'elle l'écrit. `position` : sa place parmi les auteurs (1 =
 * premier·e), null si elle ne la dit pas ; `date` : AAAA ou AAAA-MM ; `link` : arXiv, DOI, PDF,
 * dépôt — une adresse web, rien d'autre.
 */
export interface ResearchItem {
  kind: ResearchKind;
  title: string;
  authors: string[];
  position: number | null;
  venue: string;
  date: string;
  status: ResearchStatus | "";
  link: string;
  supervisor: string;
}
export const RESEARCH_MAX = 15;
/** Ce que sa liste peut peser (le profil entier tient en 32 Ko, migration 050) : au-delà, les derniers travaux ne sont pas gardés. */
const RESEARCH_MAX_BYTES = 9_000;
/** L'ancre de la section dans Réglages : le copilote y envoie (« Ajouter une publication »). */
export const RESEARCH_ANCHOR = "recherche";

export function emptyResearchItem(): ResearchItem {
  return { kind: "paper", title: "", authors: [], position: null, venue: "", date: "", status: "", link: "", supervisor: "" };
}

/** Mentions britanniques, de la meilleure à la moins bonne (miroir : `UK_CLASSES`, scraper/apply/grades.py). */
export const UK_CLASSES = ["first", "2:1", "2:2", "third"] as const;
export type UkClass = (typeof UK_CLASSES)[number];
export const UK_CLASS_LABELS: Record<UkClass, string> = { first: "First", "2:1": "2:1", "2:2": "2:2", third: "Third" };
/**
 * Une table de conversion écrite par la personne, vers UNE échelle : des points (sa note → la
 * note convertie) vers une échelle de nombres (`to: 100` : un pourcentage), ou des seuils (à
 * partir de quelle note → quelle mention) vers les mentions britanniques (`to: "uk"`).
 */
export type GradeTable = { name: string; to: number; points: [number, number][] } | { name: string; to: "uk"; points: [number, UkClass][] };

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
  skills: { programming_languages: [] },
  education: { school: "", degree: "", field: "", field_aliases: [], start_year: null, start_month: null, graduation_year: null, graduation_month: null, high_school: "", high_school_country: "", high_school_year: null, gpa: "", gpa_tables: [] },
  employment: { current: "" },
  spoken_languages: [],
  role_preference: [],
  research: [],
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
/** Des noms déclarés par la personne, dans SON ordre : ni vide, ni doublon (à la casse près), bornés. */
function names(value: unknown, max: number, count: number): string[] {
  const out: string[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const name = text(entry, max);
    if (name && !out.some((kept) => kept.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out.slice(0, count);
}
/** Une liste de noms telle qu'on la saisit dans un champ (« Python, C++ ») : sans vide ni doublon — les bornes propres à chaque liste sont posées à l'enregistrement (`cleanProfile`) —, et telle qu'on la relit. */
export function namesFromText(value: string): string[] {
  return names(value.split(","), 120, 30);
}
export function namesToText(list: readonly string[]): string {
  return list.join(", ");
}
/** Une date du calendrier, AAAA-MM-JJ (celle d'un champ `date`) ; sinon rien. */
function day(value: unknown): string {
  const raw = text(value, 10);
  const at = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!at) return "";
  const date = new Date(Date.UTC(Number(at[1]), Number(at[2]) - 1, Number(at[3])));
  return date.getUTCFullYear() === Number(at[1]) && date.getUTCMonth() === Number(at[2]) - 1 && date.getUTCDate() === Number(at[3]) ? raw : "";
}

const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const pairs = (value: unknown): unknown[][] => (Array.isArray(value) ? value.filter((pair): pair is unknown[] => Array.isArray(pair) && pair.length === 2).slice(0, 12) : []);

/** Une table de mentions : au moins deux seuils, qui décroissent avec les mentions. Sinon rien. */
function ukTableOf(name: string, raw: unknown): GradeTable | null {
  const points = pairs(raw)
    .map(([note, mention]) => [finite(note), mention] as const)
    .sort((a, b) => (b[0] ?? 0) - (a[0] ?? 0));
  if (points.length < 2 || points.some(([note, mention]) => note === null || !(UK_CLASSES as readonly unknown[]).includes(mention))) return null;
  const ranks = points.map(([, mention]) => UK_CLASSES.indexOf(mention as UkClass));
  const notes = points.map(([note]) => note as number);
  const descending = ranks.every((rank, i) => i === 0 || rank > ranks[i - 1]) && notes.every((note, i) => i === 0 || note < notes[i - 1]);
  return descending ? { name, to: "uk", points: points.map(([note, mention]) => [note as number, mention as UkClass]) } : null;
}

/** Une table de points vers une échelle de nombres : au moins deux, notes d'origine distinctes, dans l'échelle. */
function numericTableOf(name: string, to: number, raw: unknown): GradeTable | null {
  const points = pairs(raw).map(([from, converted]) => [finite(from), finite(converted)] as const);
  if (points.length < 2 || points.some(([from, converted]) => from === null || converted === null || converted > to)) return null;
  const clean = (points as [number, number][]).slice().sort((a, b) => a[0] - b[0]);
  return new Set(clean.map(([from]) => from)).size === clean.length ? { name, to, points: clean.map(([from, converted]) => [from, converted]) } : null;
}

/** Ses tables de conversion : bien formées, ou ignorées — jamais réparées. Une par échelle d'arrivée. */
function gradeTables(value: unknown): GradeTable[] {
  const out: GradeTable[] = [];
  for (const entry of Array.isArray(value) ? value.slice(0, 12) : []) {
    const table = obj(entry);
    const name = text(table.name, 60);
    const to = typeof table.to === "string" ? table.to.trim().toLowerCase() : table.to;
    const made = to === "uk" ? ukTableOf(name, table.points) : typeof to === "number" && Number.isFinite(to) && to > 0 && to <= 1000 ? numericTableOf(name, to, table.points) : null;
    if (made && !out.some((kept) => kept.to === made.to)) out.push(made);
  }
  return out.slice(0, 6);
}

/** La table de mentions faite de ce qu'elle saisit (un seuil par mention, vide = non dit) ; null : pas une table. */
export function ukTable(thresholds: Record<UkClass, number | null>): GradeTable | null {
  return ukTableOf("", UK_CLASSES.filter((mention) => thresholds[mention] !== null).map((mention) => [thresholds[mention], mention]));
}

/** La table vers un pourcentage faite des lignes complètes qu'elle saisit ; null : pas une table. */
export function percentTable(points: [number | null, number | null][]): GradeTable | null {
  return numericTableOf("", 100, points.filter(([from, converted]) => from !== null && converted !== null));
}

/** Les seuils de sa table de mentions, tels qu'elle les a saisis. */
export function ukThresholds(tables: GradeTable[]): Record<UkClass, number | null> {
  const table = tables.find((t) => t.to === "uk");
  const out = Object.fromEntries(UK_CLASSES.map((mention) => [mention, null])) as Record<UkClass, number | null>;
  for (const [note, mention] of table?.to === "uk" ? table.points : []) out[mention] = note;
  return out;
}

/** Les points de sa table vers un pourcentage. */
export function percentPoints(tables: GradeTable[]): [number, number][] {
  const table = tables.find((t) => t.to === 100);
  return table && table.to !== "uk" ? table.points : [];
}

/** Ses tables, avec celle de cette échelle remplacée (ou retirée : `null`). Les autres restent. */
export function withTable(tables: GradeTable[], to: GradeTable["to"], table: GradeTable | null): GradeTable[] {
  return [...tables.filter((t) => t.to !== to), ...(table ? [table] : [])];
}

/** Une adresse web (« arxiv.org/abs/… » est lue en https) ; autre chose : rien. */
export function webLink(value: unknown): string {
  // (Coupé à 301 : un lien plus long est refusé plus bas, jamais gardé tronqué — comme `_web_link`.)
  const raw = text(value, 301);
  if (!raw) return "";
  const full = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(full);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") && full.length <= 300 ? full : "";
  } catch {
    return "";
  }
}

/** Une date de publication : AAAA ou AAAA-MM (celle d'un champ `month`) ; sinon rien. */
function publicationDate(value: unknown): string {
  const raw = text(value, 7);
  return /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(raw) && year(raw.slice(0, 4)) !== null ? raw : "";
}

/** Un travail, s'il a un type connu et un titre — sinon null : ignoré, jamais réparé. */
function researchItem(value: unknown): ResearchItem | null {
  const r = obj(value);
  const kind = RESEARCH_KINDS.find((k) => k === r.kind);
  const title = text(r.title, 300);
  if (!kind || !title) return null;
  const authors = names(r.authors, 80, 20);
  const position = typeof r.position === "number" && Number.isInteger(r.position) && r.position >= 1 && r.position <= authors.length ? r.position : null;
  return {
    kind,
    title,
    authors,
    position,
    venue: text(r.venue, 160),
    date: publicationDate(r.date),
    status: RESEARCH_STATUSES.find((st) => st === r.status) ?? "",
    link: webLink(r.link),
    supervisor: text(r.supervisor, 100),
  };
}

/** Ses travaux, dans son ordre, bornés en nombre et en poids : ce qui dépasse n'est pas gardé. */
function researchList(value: unknown): ResearchItem[] {
  const out: ResearchItem[] = [];
  let bytes = 2;
  for (const entry of Array.isArray(value) ? value : []) {
    const item = researchItem(entry);
    if (!item) continue;
    bytes += new TextEncoder().encode(JSON.stringify(item)).length + 2;
    if (out.length === RESEARCH_MAX || bytes > RESEARCH_MAX_BYTES) break;
    out.push(item);
  }
  return out;
}

export function cleanProfile(input: unknown): ApplyProfileData {
  const p = obj(input);
  const [identity, links, education, employment, availability, application, documents, skills] = ["identity", "links", "education", "employment", "availability", "application", "documents", "skills"].map((k) => obj(p[k]));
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
    skills: { programming_languages: names(skills.programming_languages, 40, 30) },
    education: {
      school: text(education.school, 160),
      degree: text(education.degree, 120),
      field: text(education.field, 120),
      field_aliases: names(education.field_aliases, 120, 12),
      start_year: year(education.start_year),
      start_month: month(education.start_month),
      graduation_year: year(education.graduation_year),
      graduation_month: month(education.graduation_month),
      high_school: text(education.high_school, 160),
      high_school_country: text(education.high_school_country, 80),
      high_school_year: year(education.high_school_year),
      gpa: text(education.gpa, 40),
      gpa_tables: gradeTables(education.gpa_tables),
    },
    employment: { current: text(employment.current, 160) },
    spoken_languages: (Array.isArray(p.spoken_languages) ? p.spoken_languages : []).map((l) => text(l, 40)).filter(Boolean).slice(0, 12),
    role_preference: names(p.role_preference, 60, 12),
    research: researchList(p.research),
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
