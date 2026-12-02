/**
 * Les documents qu'un compte confie à Kairo pour ses candidatures — module pur.
 *
 * Ils se déposent une fois dans Réglages › Profil candidat (ou à l'accueil) et vivent dans le
 * stockage privé du compte (`apply-documents/<compte>/…`, migration 050 : PDF, 5 Mo, chacun son
 * dossier) : Mon CV les lit ; le plan d'un dossier de candidature (`scraper/apply_worker.py`, celui
 * du MCP) sait qu'ils existent et propose de les joindre.
 *
 * Jamais dans un journal, un rapport ni un prompt : ni le contenu, ni le lien.
 */

export const DOCUMENT_BUCKET = "apply-documents";
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
/** Durée d'un lien de téléchargement signé : le temps de le lire, pas de le garder. */
export const DOCUMENT_LINK_SECONDS = 60;

export const DOCUMENT_KINDS = ["cv", "transcript"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface DocumentSpec {
  /** Nom dans le dossier du compte : un seul par type, remplacé à chaque dépôt. */
  stored: string;
  label: string;
}

export const DOCUMENTS: Record<DocumentKind, DocumentSpec> = {
  cv: {
    stored: "cv.pdf",
    label: "CV",
  },
  transcript: {
    stored: "transcript.pdf",
    label: "Relevé de notes",
  },
};

/** Le type demandé, s'il existe : tout le reste (chemin, nom de fichier, autre type) est refusé. */
export function documentKind(value: unknown): DocumentKind | null {
  return typeof value === "string" && (DOCUMENT_KINDS as readonly string[]).includes(value) ? (value as DocumentKind) : null;
}

/**
 * Le PDF adapté à une offre (« Mon CV » adapté, migration 179) : stockage privé à part, un
 * fichier par Adaptation, dans le dossier du compte.
 */
export const ADAPTED_BUCKET = "cv-adapted";
export const adaptedPath = (userId: string, adaptationId: string): string => `${userId}/${adaptationId}.pdf`;

/** Chemin d'un document dans le stockage : toujours dans le dossier du compte. */
export const documentPath = (userId: string, kind: DocumentKind): string => `${userId}/${DOCUMENTS[kind].stored}`;

/** Ce que le compte a déposé, d'après les noms de son dossier. */
export function documentsIn(names: Iterable<string>): Record<DocumentKind, boolean> {
  const present = new Set(names);
  return { cv: present.has(DOCUMENTS.cv.stored), transcript: present.has(DOCUMENTS.transcript.stored) };
}

/** Pourquoi ce fichier ne peut pas être déposé ; null : il peut l'être. `head` : ses premiers octets. */
export function documentProblem(file: { type: string; size: number }, head: Uint8Array): string | null {
  if (file.size > DOCUMENT_MAX_BYTES) return "Ce fichier dépasse 5 Mo.";
  // Le type annoncé ne suffit pas : un PDF commence par « %PDF- ».
  if (file.type !== "application/pdf" || String.fromCharCode(...head.slice(0, 5)) !== "%PDF-") return "Il faut un fichier PDF.";
  return null;
}
