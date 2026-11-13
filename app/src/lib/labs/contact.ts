/**
 * Écrire à un labo (CONTEXT.md, migration 211) — module pur : ce que la personne saisit d'un
 * responsable de labo, ce que le worker en a lu (publications OpenAlex, brouillons vérifiés par
 * le code), et ce que l'écran en dit. Kairo ne trouve jamais un nom lui-même : tout vient de la
 * personne, et rien ne part sans elle (elle copie, ou ouvre sa messagerie).
 */

export const MAX_PAPERS = 3;
export const MAX_CONTACTS = 50;
export const DRAFTS_PER_DAY = 8;

export type LabLanguage = "fr" | "en";

export interface LabPaper {
  workId: string;
  title: string;
  year: number | null;
  url: string;
  venue: string | null;
}

export type LabDraftStatus = "queued" | "ready" | "failed";
export type LabDraftError = "error" | "rejected" | "closed" | "quota" | "cap";

export interface LabDraft {
  id: string;
  papers: string[];
  status: LabDraftStatus;
  subject: string | null;
  body: string | null;
  linkedin: string | null;
  cited: string[];
  error: LabDraftError | null;
  createdAt: string;
  readyAt: string | null;
}

export type LabPapersError = "error" | "no_author" | "not_found" | "ambiguous" | "closed";

export interface LabContact {
  id: string;
  firstName: string;
  lastName: string;
  labName: string | null;
  institution: string;
  pageUrl: string;
  email: string | null;
  authorRef: string | null;
  period: string | null;
  language: LabLanguage;
  opportunityId: string | null;
  reseauPersonId: string | null;
  papersRequestedAt: string | null;
  papersError: LabPapersError | null;
  papers: LabPaper[];
  /** Les plus récents d'abord. */
  drafts: LabDraft[];
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* Identifiant d'auteur — même règle que `scraper/lab_contact.py`      */
/* (témoin : scraper/tests/fixtures/lab/author_refs.json)              */
/* ------------------------------------------------------------------ */
const ORCID_RE = /^(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\/?$/;
const OPENALEX_RE = /^(?:https?:\/\/(?:api\.)?openalex\.org\/(?:authors\/)?)?(A\d{4,12})\/?$/;

/** L'identifiant ORCID ou OpenAlex collé, sans son adresse ; null pour tout le reste (un nom n'en est pas un). */
export function authorRef(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  return ORCID_RE.exec(text)?.[1] ?? OPENALEX_RE.exec(text)?.[1] ?? null;
}

/* ------------------------------------------------------------------ */
/* Saisie                                                             */
/* ------------------------------------------------------------------ */
export interface LabContactRaw {
  firstName: string;
  lastName: string;
  labName: string;
  institution: string;
  pageUrl: string;
  email: string;
  authorRef: string;
  period: string;
  language: LabLanguage;
}

export interface LabContactValue {
  firstName: string;
  lastName: string;
  labName: string | null;
  institution: string;
  pageUrl: string;
  email: string | null;
  authorRef: string | null;
  period: string | null;
  language: LabLanguage;
}

export type LabField = keyof LabContactRaw;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** La saisie, bornée comme la base la borne (migration 211) ; sinon le message de chaque champ. */
export function labContactInput(raw: LabContactRaw): { ok: true; value: LabContactValue } | { ok: false; errors: Partial<Record<LabField, string>> } {
  const errors: Partial<Record<LabField, string>> = {};
  const firstName = squash(raw.firstName);
  const lastName = squash(raw.lastName);
  const labName = squash(raw.labName);
  const institution = squash(raw.institution);
  const pageUrl = raw.pageUrl.trim();
  const email = raw.email.trim();
  const ref = raw.authorRef.trim();
  const period = squash(raw.period);
  if (!firstName || firstName.length > 80) errors.firstName = "Prénom manquant : écris-le tel que sa page l'écrit.";
  if (!lastName || lastName.length > 80) errors.lastName = "Nom manquant : écris-le tel que sa page l'écrit.";
  if (labName.length > 120) errors.labName = "120 caractères au plus.";
  if (!institution || institution.length > 160) errors.institution = "Établissement manquant (« EPFL », « ETH Zurich »…).";
  if (!/^https:\/\/\S+$/.test(pageUrl) || pageUrl.length > 500) errors.pageUrl = "Adresse en https:// attendue : la page du labo ou du responsable.";
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) errors.email = "Adresse e-mail incomplète : corrige-la ou laisse le champ vide.";
  if (ref && !authorRef(ref)) errors.authorRef = "Ce n'est ni un ORCID (0000-0002-1825-0097) ni un identifiant OpenAlex (A5023888391). Un nom ne suffit pas.";
  if (period.length > 120) errors.period = "120 caractères au plus.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      firstName,
      lastName,
      labName: labName || null,
      institution,
      pageUrl,
      email: email || null,
      authorRef: ref ? authorRef(ref) : null,
      period: period || null,
      language: raw.language === "en" ? "en" : "fr",
    },
  };
}

/* ------------------------------------------------------------------ */
/* Ce que l'écran en dit                                              */
/* ------------------------------------------------------------------ */

/** Le titre de la carte du Pipeline (offre privée `lab_request`). */
export function labRequestTitle(c: { labName: string | null; firstName: string; lastName: string }): string {
  if (c.labName) return `Stage de recherche — ${c.labName}`;
  const name = `${c.firstName} ${c.lastName}`.trim();
  return `Stage de recherche — labo ${/^[aeiouyhéèêàâîôû]/i.test(name) ? "d'" : "de "}${name}`;
}

/** Le brouillon ouvert dans la messagerie de la personne : rien ne part sans elle. */
export function mailtoHref(email: string | null, draft: { subject: string; body: string }): string | null {
  if (!email) return null;
  // L'adresse est saisie par la personne : ni « ? » ni « & » ni « # » ne doit y ajouter un destinataire ou un champ.
  const [local, domain, ...rest] = email.split("@");
  if (!local || !domain || rest.length) return null;
  return `mailto:${encodeURIComponent(local)}@${encodeURIComponent(domain)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
}

export type LabState = "no_author" | "papers" | "reading" | "choose" | "writing" | "ready" | "failed";

/** Où en est la demande : ce que la carte montre en premier. */
export function labState(c: Pick<LabContact, "authorRef" | "papersRequestedAt" | "papersError" | "papers" | "drafts">): LabState {
  const latest = c.drafts[0];
  if (latest?.status === "queued") return "writing";
  if (latest?.status === "ready") return "ready";
  if (latest?.status === "failed") return "failed";
  if (c.papersRequestedAt) return "reading";
  if (c.papers.length > 0) return "choose";
  return c.authorRef ? "papers" : "no_author";
}

/**
 * Les brouillons sont réservés au propriétaire au départ (décision de Ben du 27/10, défaut
 * modifiable) : un autre compte ne les a que si `NEXT_PUBLIC_KAIRO_LAB_PUBLIC` = « 1 », miroir de
 * `KAIRO_LAB_PUBLIC` sur le worker. Les publications se lisent pour tous.
 */
export function draftsOpen(owner: boolean, flag: string | undefined): boolean {
  return owner || flag === "1";
}

/** Quelque chose attend le worker : l'écran relit la base de temps en temps. */
export function labPending(contacts: LabContact[]): boolean {
  return contacts.some((c) => !!c.papersRequestedAt || c.drafts.some((d) => d.status === "queued"));
}

export const PAPERS_ERROR_LABEL: Record<LabPapersError, string> = {
  error: "OpenAlex n'a pas répondu. Réessaie dans un moment.",
  no_author: "Ajoute son identifiant ORCID ou OpenAlex : Kairo ne cherche jamais un chercheur par son nom.",
  not_found: "Aucune publication pour cet identifiant dans OpenAlex. Vérifie-le sur sa page ORCID.",
  ambiguous: "Cet ORCID est rattaché à plusieurs auteurs dans OpenAlex : colle plutôt son identifiant OpenAlex (A…), sur sa page openalex.org.",
  closed: "La lecture des publications est fermée pour l'instant.",
};

export const DRAFT_ERROR_LABEL: Record<LabDraftError, string> = {
  error: "Le brouillon n'a pas pu être écrit. Réessaie dans un moment.",
  rejected: "Le brouillon ne tenait pas les règles (lien, chiffre ou publication inventés) : il a été jeté. Redemande-le.",
  closed: "L'écriture des brouillons est fermée pour l'instant : écris ton e-mail toi-même.",
  quota: "Quota de brouillons du mois atteint : il revient le mois prochain.",
  cap: "Le plafond de dépense de Kairo est atteint : réessaie plus tard.",
};
