/**
 * Les documents qu'un compte confie à Kairo pour ses candidatures — module pur.
 *
 * Le copilote ne déposait que les fichiers choisis à la main dans le panneau de l'extension,
 * appareil par appareil : neuf formulaires sur neuf sont partis sans CV ni relevé (série du
 * 13/10, point 16). Ils se déposent une fois dans Réglages et vivent dans le stockage privé du
 * compte (`apply-documents/<compte>/…`, migration 050 : PDF, 5 Mo, chacun son dossier) ;
 * l'extension les demande au moment de remplir, par un lien court, et les pose dans le champ de
 * la page. Un fichier choisi dans le panneau passe toujours devant.
 *
 * Jamais dans un journal, un rapport ni un prompt : ni le contenu, ni le lien.
 */

export const DOCUMENT_BUCKET = "apply-documents";
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
/** Durée du lien de téléchargement rendu à l'extension : le temps de le lire, pas de le garder. */
export const DOCUMENT_LINK_SECONDS = 60;

export const DOCUMENT_KINDS = ["cv", "transcript"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface DocumentSpec {
  /** Nom dans le dossier du compte : un seul par type, remplacé à chaque dépôt. */
  stored: string;
  label: string;
  /** Ce que la personne lit quand le document manque : quoi faire. */
  missing: string;
}

export const DOCUMENTS: Record<DocumentKind, DocumentSpec> = {
  cv: {
    stored: "cv.pdf",
    label: "CV",
    missing: "Pas de CV dans ton profil Kairo : dépose-le dans Réglages › Copilote, ou joins-le dans la page.",
  },
  transcript: {
    stored: "transcript.pdf",
    label: "Relevé de notes",
    missing: "Pas de relevé de notes dans ton profil Kairo : dépose-le dans Réglages › Copilote, ou joins-le dans la page.",
  },
};

/** Le type demandé, s'il existe : tout le reste (chemin, nom de fichier, autre type) est refusé. */
export function documentKind(value: unknown): DocumentKind | null {
  return typeof value === "string" && (DOCUMENT_KINDS as readonly string[]).includes(value) ? (value as DocumentKind) : null;
}

/**
 * Le PDF adapté à une offre (« Mon CV » adapté, migration 179) : stockage privé à part, un
 * fichier par Adaptation, dans le dossier du compte. Le copilote le dépose à la place du CV pour
 * la candidature à cette offre.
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
