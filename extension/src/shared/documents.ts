/**
 * Les documents du compte (CV, relevé de notes), vus de l'extension — module pur.
 *
 * Un document se dépose une fois dans Kairo (Réglages) ; au moment de remplir, le service
 * worker demande à Kairo un lien court, lit le fichier et le rend au script de page, qui le pose
 * dans le champ. Il n'est jamais gardé sur l'appareil, ni écrit dans un journal. Un fichier
 * choisi dans le panneau (gardé sur l'appareil, lui) passe devant.
 */
import type { FileKind, StoredFile } from "./messages";

/** Les documents que Kairo garde pour le compte ; une lettre ne vit que sur l'appareil. */
export type ProfileKind = Extract<FileKind, "cv" | "transcript">;
export const PROFILE_KINDS: readonly ProfileKind[] = ["cv", "transcript"];
export const isProfileKind = (kind: FileKind): kind is ProfileKind => (PROFILE_KINDS as readonly FileKind[]).includes(kind);

/** Ce qui sera déposé, vu du panneau : le fichier de l'appareil (son nom) et ce que le profil tient. */
export interface DocumentsState {
  /** Kairo a répondu : faux, on ne sait pas ce que le profil tient (hors ligne). */
  reachable: boolean;
  documents: Record<ProfileKind, { device: string | null; profile: boolean }>;
}

/** Même plafond que le stockage de Kairo (5 Mo). */
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

/** Le prénom et le nom du dossier, pour nommer le fichier. */
export interface Owner {
  first?: string | null;
  last?: string | null;
}

/**
 * Le document qu'attend un champ de fichier. C'est le plan qui le dit, par la source du champ :
 * jamais un libellé qui « ressemble », un relevé n'irait pas dans un champ de CV.
 */
export function fileKindOf(field: { source?: string | null; surveyKey?: string | null }): FileKind {
  const source = field.source ?? "";
  if (source === "profile:documents.transcript") return "transcript";
  if (/cover/i.test(`${source} ${field.surveyKey ?? ""}`) && source !== "profile:documents.cv_general") return "cover_letter";
  return "cv";
}

const LIGATURES: Record<string, string> = { "œ": "oe", "Œ": "OE", "æ": "ae", "Æ": "AE", "ß": "ss", "ø": "o", "Ø": "O" };

/** Un morceau de nom de fichier que tout site accepte : lettres sans accent, chiffres, tiret. */
function namePart(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/[œŒæÆßøØ]/g, (c) => LIGATURES[c])
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 40);
}

const SUFFIX: Record<ProfileKind, string> = { cv: "CV", transcript: "Transcript" };

/** Le nom du fichier que l'employeur reçoit : « Prenom_Nom_CV.pdf », sinon un nom neutre. */
export function uploadName(kind: ProfileKind, owner: Owner | null | undefined): string {
  return `${[namePart(owner?.first), namePart(owner?.last), SUFFIX[kind]].filter(Boolean).join("_")}.pdf`;
}

/** Le lien de téléchargement que Kairo rend. */
export interface DocumentLink {
  url: string;
}

/**
 * Le lien, s'il est sûr à suivre : https, sans identifiants. http n'est admis que vers l'API
 * elle-même quand l'extension est construite pour une app locale (dev, bancs).
 */
export function safeLink(value: unknown, apiBase: string): DocumentLink | null {
  const raw = (value as { url?: unknown } | null)?.url;
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === "https:") return { url: url.href };
  return url.protocol === "http:" && apiBase.startsWith("http://") && url.origin === new URL(apiBase).origin ? { url: url.href } : null;
}

/** Le contenu d'un fichier tel qu'il voyage dans un message de l'extension. */
export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const isPdf = (bytes: Uint8Array): boolean => bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";

export interface ProfileFileDeps {
  apiBase: string;
  /** Ce que `GET /documents/<type>` rend ; null : pas de document, ou Kairo injoignable. */
  link: (kind: ProfileKind) => Promise<unknown | null>;
  download: (url: string) => Promise<{ ok: boolean; bytes: Uint8Array }>;
}

/**
 * Le document que le compte a déposé dans Kairo, prêt à être posé dans la page ; null : rien à
 * déposer (absent, lien refusé, téléchargement raté, pas un PDF, trop gros) — le champ reste
 * alors à la personne, jamais un fichier douteux à la place.
 */
export async function profileFile(kind: ProfileKind, owner: Owner | null | undefined, deps: ProfileFileDeps): Promise<StoredFile | null> {
  return fileAt(kind, owner, await deps.link(kind).catch(() => null), deps);
}

async function fileAt(kind: ProfileKind, owner: Owner | null | undefined, reply: unknown, deps: Pick<ProfileFileDeps, "apiBase" | "download">): Promise<StoredFile | null> {
  const link = safeLink(reply, deps.apiBase);
  if (!link) return null;
  const got = await deps.download(link.url).catch(() => null);
  if (!got?.ok || got.bytes.length > MAX_DOCUMENT_BYTES || !isPdf(got.bytes)) return null;
  return { name: uploadName(kind, owner), type: "application/pdf", data: base64(got.bytes) };
}

export interface AdaptedFileDeps {
  apiBase: string;
  /** Ce que `GET /documents/cv?run=<remplissage>` rend ; null : Kairo injoignable. */
  link: () => Promise<unknown | null>;
  download: ProfileFileDeps["download"];
}

/**
 * Le CV adapté à l'offre de CE remplissage (« Mon CV » adapté) : il passe devant le CV de
 * l'appareil et celui du profil. null : Kairo n'en a pas (il rend alors le CV du compte, sans
 * `adapted`) — le reste de la chaîne décide, comme avant.
 */
export async function adaptedCvFile(owner: Owner | null | undefined, deps: AdaptedFileDeps): Promise<StoredFile | null> {
  const reply = await deps.link().catch(() => null);
  if ((reply as { adapted?: unknown } | null)?.adapted !== true) return null;
  return fileAt("cv", owner, reply, deps);
}
