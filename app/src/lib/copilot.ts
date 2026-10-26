/**
 * Copilote de candidature — contrat PARTAGÉ entre l'app (routes `/api/copilot/*`) et
 * l'extension Chrome (`extension/`, qui importe ce module par alias). Module PUR : aucun
 * import serveur, aucun accès réseau. Spec : docs/COPILOT-SPEC.md (§ 5.2, § 6, § 9, § 10).
 *
 * Vocabulaire (spec § 3) : un REMPLISSAGE (`copilot_run`) = le copilote à l'œuvre sur un
 * formulaire pour une candidature ; un RELEVÉ = la structure d'une étape du formulaire,
 * jamais une valeur ; un CHAMP = une ligne du dossier (question + réponse + source + état).
 * Les réponses vivent dans `application.dossier`, nulle part ailleurs.
 */
import { SELECT_TYPES, fieldOptions, isClosedSensitive, isEmptyValue, sanitizeDossier, sensitiveValue, withBenValue } from "./dossier";
import type { Dossier, DossierField, DossierFieldKind, RunnerFieldReport, RunnerReport } from "./types";
import { RESEARCH_ANCHOR } from "./apply-profile";
import { postingFromRef, postingOf } from "./ats";

export type Provider = "greenhouse" | "lever" | "ashby" | "workday" | "smartrecruiters" | "generic";

/**
 * Identifiant de l'extension chargée « non empaquetée » (clé publique de `extension/manifest.json`).
 * Une version du Web Store aura le sien : `NEXT_PUBLIC_KAIRO_EXTENSION_ID` le remplace.
 */
export const COPILOT_EXTENSION_ID = "koempadekkdkmdmfikghfdomhmmfhjao";

// Les plateformes que le copilote remplit aujourd'hui : `FILLED_BY_COPILOT` (lib/ats.ts).

export type RunState =
  | "queued"
  | "opening"
  | "reading"
  | "resolving"
  | "filling"
  | "review"
  | "unconfirmed"
  | "submitted"
  | "blocked"
  | "interrupted"
  | "abandoned";

export const TERMINAL_STATES: readonly RunState[] = ["submitted", "abandoned"];

export type BlockedReason =
  | "login_required"
  | "posting_closed"
  | "no_form"
  | "needs_permission"
  | "unsupported"
  | "error";

/** Nature d'une question : vocabulaire du dossier (hérité de Greenhouse), étendu de `date` et `checkbox`. */
export type QuestionType =
  | "input_text"
  | "textarea"
  | "input_file"
  | "multi_value_single_select"
  | "multi_value_multi_select"
  | "date"
  | "checkbox";

/** Pilote reconnu sur le contrôle (spec § 8.2) ; `unknown` = contrôle vu, aucun pilote. */
export type Widget =
  | "text"
  | "textarea"
  | "native_select"
  | "radio_group"
  | "checkbox"
  | "checkbox_group"
  | "react_select"
  | "combobox_remote"
  | "phone_intl"
  | "file"
  | "date_parts"
  | "chosen"
  | "dropdown_custom"
  | "contenteditable"
  | "unknown";

/** Longueur maximale de `group` (un en-tête de section et son explication) : l'extension coupe, le serveur borne. */
export const MAX_SURVEY_GROUP = 400;
/** Au-delà, les options d'une liste ne voyagent pas dans le relevé (`optionsState: "truncated"`). */
export const MAX_SURVEY_OPTIONS = 400;
/** Taille maximale d'un relevé accepté par `POST /runs/:id/survey` (octets, JSON). */
export const MAX_SURVEY_BYTES = 262144;
/** Remplissages par lot (spec § 9.2). */
export const MAX_BATCH = 15;

/**
 * Une question du relevé. STRUCTURE seulement : ni la valeur affichée, ni celle d'une autre
 * question. Écart avec la spec § 5.2, voulu : `dependsOn` ne porte que la clé de la question
 * dont la réponse a fait apparaître celle-ci — pas cette réponse (elle peut être sensible, et
 * un relevé reste en base).
 */
export interface SurveyQuestion {
  /** Stable dans CE formulaire (nom, id, ou rang + libellé). Sert à retrouver le contrôle. */
  key: string;
  label: string;
  help: string;
  type: QuestionType;
  widget: Widget;
  /** Absentes si la liste est distante ou dépasse MAX_SURVEY_OPTIONS. */
  options?: string[];
  optionsState: "complete" | "truncated" | "remote" | "none";
  required: boolean;
  visible: boolean;
  /**
   * Titre du bloc : la légende d'un `fieldset`, le libellé parent d'une date en plusieurs parties,
   * ou l'en-tête de la SECTION où la page pose la question, suivi du texte d'explication posé
   * dessous (« VIDEO PROMPTS - URL — Record a short video… ») — c'est parfois lui seul qui dit ce
   * qu'on attend (scraper/apply/expects.py). Du texte de la page, jamais une valeur.
   */
  group: string | null;
  dependsOn: { key: string } | null;
  /** La page a mis une valeur elle-même (analyse du CV par l'ATS) — un booléen, jamais la valeur. */
  prefilled: boolean;
  from: ("api" | "dom")[];
}

export interface Survey {
  provider: Provider;
  step: { index: number; count: number | null; title: string | null };
  questions: SurveyQuestion[];
}

/** État d'un champ (spec § 7.4). Déduit, jamais déclaré par un modèle. */
export type FieldState = "sure" | "check" | "you";

/** Classe d'une question : décide qui a le droit d'y répondre (spec § 6.1, § 7.2). */
export type FieldClass = "plain" | "free_text" | "work_auth" | "eeo" | "attestation";

/** Résultat de l'écriture RELUE d'un champ dans la page. */
export type WriteStatus = "ok" | "failed" | "skipped";

/** Pourquoi une écriture n'a pas eu lieu ou pas pris (codes stables, jamais une valeur). */
export type WriteReason =
  | "not_found" //      contrôle introuvable sur la page
  | "hidden" //         contrôle invisible ou hors écran : jamais écrit
  | "no_option" //      aucune option de la liste ne correspond
  | "ambiguous" //      plusieurs options candidates : aucune choisie
  | "no_driver" //      contrôle inconnu
  | "no_mark" //        champ incertain dont la marque n'a pas pu être posée : pas écrit
  | "occupied" //       la page porte déjà une valeur que ni le dossier ni le copilote n'y ont mise : jamais écrasée
  | "forbidden" //      mot de passe, paiement, captcha, bouton final
  | "verify_failed" //  la relecture ne montre pas la valeur voulue
  | "no_file" //        document absent de l'appareil
  | "error";

export type FieldValue = string | string[] | boolean;

/**
 * Une autre réponse possible, proposée d'un clic à côté de celle qu'un champ « à vérifier »
 * porte (posée par le cerveau : `advice.choices` du dossier, scraper/apply/fill.py).
 */
export interface FieldChoice {
  /** Ce que le bouton dit (« Convertir sur 0.0 - 4.0 : 3.6, tranche « 3.51 - 3.75 » »). */
  label: string;
  value: string;
  /** Champs qui changent AVEC (l'échelle avec la tranche) : clé du dossier → valeur. */
  also?: Record<string, string>;
}

/** Un champ tel que le panneau et le script de page le reçoivent (`GET /runs/:id`). */
export interface PanelField {
  /** Clé du dossier. */
  key: string;
  /** Clé de la question dans le relevé de la page ; null : absente de l'étape affichée. */
  surveyKey: string | null;
  label: string;
  type: string;
  kind: DossierFieldKind;
  cls: FieldClass;
  widget: Widget | null;
  required: boolean;
  step: number;
  /** Rang de la question dans la page (ordre du relevé) ; absent : inconnu. */
  rank?: number;
  /** Ce que la page montre pour ce champ quand ce n'est pas la valeur du dossier mot pour mot (alias). */
  shown?: string;
  state: FieldState;
  /** Réponse à écrire. Vide quand il n'y en a pas ; jamais celle d'un sensible ouvert. */
  value: FieldValue;
  options: string[];
  /** Code de source (`profile:education.school`, `page`, `llm`, `user`…). */
  source: string;
  /** La même, en clair, pour le dépliage du champ (« profil · école »). */
  sourceLabel: string;
  /** Pourquoi le champ est « à toi », en clair ; null sinon. */
  note: string | null;
  /** Pourquoi le champ est « à vérifier », en clair. Absent pour tout autre état. */
  why?: string;
  /** Autres réponses proposées d'un clic, pour un champ à vérifier ou laissé à la personne faute de réponse (trois au plus). */
  choices?: FieldChoice[];
  /** Où compléter son profil pour que la question se règle seule la prochaine fois (`ADD_LINKS`). */
  add?: { label: string; path: string };
  /** Facultatif laissé vide : rien à régler — hors du compte « à toi ». */
  optional?: true;
  /** Relu (« ok » ou correction) — ISO ; null : pas relu. Sans objet pour un champ sûr. */
  reviewedAt: string | null;
  write: WriteStatus | null;
  writeReason: WriteReason | null;
  /** Éditable dans le panneau (ni fichier, ni sensible ouvert, ni case de consentement). */
  editable: boolean;
  /** Case de consentement cochée par la règle de la personne : elle peut la décocher d'un clic. */
  uncheck?: true;
  /** Sensible ouvert : la réponse ne quitte pas l'appareil. */
  local: boolean;
  /**
   * « Retenir pour mes prochaines candidatures » : `offer` — elle vient de répondre elle-même,
   * la réponse peut être gardée ; `kept` — elle l'est. Absent : ce champ ne se retient pas
   * (fait du profil, proposition pas encore la sienne, réponse sensible, case, document, texte).
   */
  retain?: "offer" | "kept";
  /** La réponse est propre à cet employeur (son nom) : retenue, elle ne vaudra que pour lui. */
  retainFor?: string;
  /**
   * Indices d'écriture posés par le cerveau : autres libellés acceptables dans une liste (alias
   * du profil), noms du pays du profil pour départager une ville. Jamais pour un champ sensible.
   */
  hints?: { variants?: string[]; countryNames?: string[] };
  /**
   * Sa réponse en décide d'autres (le lieu choisi décide du droit au travail d'une offre à
   * plusieurs pays, point 37 du test réel) : le script de page relit le formulaire quand elle
   * la change, pour que le cerveau repasse. Posé par le worker (`decides`).
   */
  decides?: true;
  /**
   * Le cerveau a retiré la réponse qu'il avait tirée d'un choix d'avant (le lieu) : ce que le
   * copilote avait écrit dans la page s'en va aussi, si la page le montre encore tel quel.
   */
  withdrawn?: true;
  /**
   * Un exercice demandé par l'employeur (point 40 du test réel) : une tâche à faire, jamais
   * remplie ; `minutes` : la durée que la page annonce, null si elle n'en dit rien.
   */
  task?: { minutes: number | null };
  /**
   * Clés de relevé qui reçoivent la MÊME valeur, écrites avec le champ (confirmation d'e-mail).
   * Posées par le cerveau ; un miroir qui ne prend pas, et le champ est « écriture ratée ».
   */
  mirrors?: string[];
}

export interface RunCounts {
  fields: number;
  sure: number;
  check: number;
  /** Ce qui reste à la personne — sans les facultatifs laissés vides. */
  you: number;
  /** « à vérifier » écrits dans la page et pas encore relus (spec § 9.5). */
  unreviewed: number;
  /** Facultatifs laissés vides : rien à régler. */
  optional: number;
}

export interface RunSummary {
  id: string;
  applicationId: string;
  batchId: string | null;
  position: number;
  state: RunState;
  blockedReason: BlockedReason | null;
  provider: Provider | null;
  /** Adresse à ouvrir : celle du formulaire si elle est connue, sinon celle de l'annonce. */
  openUrl: string | null;
  formUrl: string | null;
  /**
   * Identité de l'annonce (`<board>/<numéro>`, board en minuscules), tenue par le serveur : une
   * page ne se rattache à ce remplissage que si SON adresse désigne exactement cette annonce.
   * null : aucune annonce identifiable — aucune page ne s'y rattache.
   */
  jobRef: string | null;
  stepIndex: number;
  stepCount: number | null;
  counts: RunCounts | null;
  job: { title: string | null; company: string | null; location: string | null };
  createdAt: string;
}

/** Le cerveau, vu de l'extension : rien en cours, une tâche ouverte, ou le worker ne répond pas. */
export type BrainStatus = "idle" | "pending" | "waiting";

/**
 * Ce que la dernière tâche du cerveau a à dire à la personne — un code stable, jamais une
 * réponse. `no_profile` : rien à écrire, son profil candidat est vide. Les quatre suivants :
 * le formulaire est rempli par les règles seules (quota du plan, plafond du compte, plafond
 * de Kairo, modèle indisponible). `mac_unreachable` : le compte est servi par le Mac de son
 * propriétaire, qui n'a pas répondu — règles seules aussi, sans aucun appel payant (décision de
 * Ben du 12/10). Les autres : la préparation n'a pas abouti.
 */
export type BrainNotice = "no_profile" | "quota" | "spend_cap" | "global_cap" | "unavailable" | "subscription" | "mac_unreachable" | "unsupported" | "form_mismatch" | "failed";

export interface RunView {
  run: RunSummary;
  /** Change à chaque écriture du dossier : `GET /runs/:id/fields?after=<version>`. */
  version: string;
  brain: BrainStatus;
  /** Absent : rien à dire. */
  notice?: BrainNotice | null;
  /** La tâche en file, pas encore prise, est pour le Mac du propriétaire (son abonnement) : le dire tel quel. */
  brainOnMac?: boolean;
  fields: PanelField[];
}

/** `GET /api/copilot/config`. */
export interface CopilotConfig {
  minExtensionVersion: string;
  /** Coupe-circuit : adaptateurs arrêtés sans publier d'extension. */
  disabledProviders: Provider[];
  /** Coupe-circuit « sans marques » par adaptateur : les incertains retombent « proposés ». */
  marksDisabled: Provider[];
  /** Toujours faux en S1 : l'envoi auto n'existe pas encore (spec § 9.6, jalon S5). */
  autosend: { enabled: false; certified: [] };
}

/** Ce que l'extension envoie par `PATCH /runs/:id`. Jamais `submitted` (route dédiée). */
export interface RunPatch {
  state?: Exclude<RunState, "submitted" | "queued">;
  blockedReason?: BlockedReason | null;
  provider?: Provider;
  formUrl?: string;
  stepIndex?: number;
  stepCount?: number | null;
  /**
   * Résultat de l'écriture relue, par clé de champ du dossier. `chosen` : l'option que la page
   * montre quand ce n'est pas la valeur du dossier mot pour mot (alias du profil) — jamais
   * gardée pour un champ sensible.
   */
  writes?: Record<string, { write: WriteStatus; reason?: WriteReason; chosen?: string }>;
  /** Signe de vie seul : corps `{}`. */
}

/** Sort d'un champ à l'envoi (`POST /runs/:id/submitted`) : des booléens, aucune valeur. */
export interface FieldOutcome {
  key: string;
  written: boolean;
  verified: boolean | null;
  finalSame: boolean | null;
  finalEmpty: boolean | null;
  correctedIn: "panel" | "page" | null;
}

export interface SubmittedBody {
  outcomes: FieldOutcome[];
  /** La preuve : adresse et texte de la confirmation (borné), jamais une réponse. */
  confirmation: { url: string; text: string } | null;
}

/* ------------------------------------------------------------------ */
/* Appairage de l'extension depuis l'app (migration 087)               */
/* ------------------------------------------------------------------ */

/** Base 32 de Crockford : ni I, ni L, ni O, ni U — rien qui se confonde à la lecture. */
export const PAIRING_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PAIRING_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** `POST /auth/pairing` : le code à taper dans le panneau, montré une fois. */
export interface PairingCode {
  /** `XXXX-XXXX`. */
  code: string;
  expiresAt: string;
}

/** `GET /auth/pairings` : une extension connectée à ce compte. */
export interface PairedExtension {
  id: string;
  connectedAt: string;
}

/** `POST /auth/pair` : la session de l'extension. */
export interface PairedSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  email: string;
}

/**
 * Un code d'appairage neuf : 8 caractères (40 bits) tirés par `randomInt(32)`. Les 3 premiers
 * retrouvent la ligne en base (pas secrets) ; les 5 suivants n'y sont gardés que hachés.
 */
export function newPairingCode(randomInt: (max: number) => number): { code: string; selector: string; verifier: string } {
  const raw = Array.from({ length: 8 }, () => PAIRING_ALPHABET[randomInt(PAIRING_ALPHABET.length)]).join("");
  return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, selector: raw.slice(0, 3), verifier: raw.slice(3) };
}

/**
 * Le code tel que la personne l'a tapé. Tolère la casse, les espaces, le tiret, et les lettres
 * qu'on confond avec un chiffre (O → 0, I et L → 1). null : ce n'est pas un code. La fonction
 * Supabase `copilot-pair` lit les codes de la même façon (un test tient les deux d'accord).
 */
export function parsePairingCode(typed: unknown): { selector: string; verifier: string } | null {
  if (typeof typed !== "string" || typed.length > 32) return null;
  const code = typed.toUpperCase().replace(/[\s\u2010-\u2015-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return PAIRING_CODE.test(code) ? { selector: code.slice(0, 3), verifier: code.slice(3) } : null;
}

/** Codes d'erreur stables des routes ; `message` est en français, pour le panneau. */
export type CopilotErrorCode =
  | "unauthenticated"
  | "not_found"
  | "invalid"
  | "quota_exceeded"
  /** Paywall : le compte n'a pas d'abonnement en cours (402). */
  | "subscription_required"
  | "run_not_live"
  | "already_running"
  /** L'employeur plafonne ses candidatures (« maximum of N applications ») et le compte y est. */
  | "employer_limit"
  /** L'annonce de l'offre est retirée (passe de nuit, migration 125) : rien n'est préparé. */
  | "offer_expired"
  /** Le compte est déjà en process dans l'entreprise (126) : il faut sa confirmation. */
  | "company_in_process"
  /** Délai de recandidature pas écoulé, ou une candidature par saison déjà partie (150-151) : il faut sa confirmation. */
  | "reapply_too_early"
  | "extension_too_old"
  | "brain_unavailable"
  | "unsupported"
  | "server";

/**
 * Ce que l'extension répond au site de Kairo (`externally_connectable`) — TOUJOURS quelque chose
 * depuis la 0.3.0 : un silence passait pour « pas d'extension » (test réel du 13/10). Lu par le
 * site (`copilot-client.ts`), écrit par le service worker (`extension/src/background/sw.ts`).
 * `paired` (ping) : une session Kairo est gardée dans l'extension. `code` : `unauthenticated`,
 * `unsupported` (demande inconnue de cette version), `invalid`, `offline`, `server`…
 */
export interface ExtensionReply {
  ok?: boolean;
  code?: string;
  version?: string;
  paired?: boolean;
  opened?: number;
  queued?: number;
}

export interface CopilotError {
  error: { code: CopilotErrorCode; message: string };
}

/* ------------------------------------------------------------------ */
/* Fonctions pures (jalon S1)                                          */
/* ------------------------------------------------------------------ */

export const PROVIDERS: readonly Provider[] = ["greenhouse", "lever", "ashby", "workday", "smartrecruiters", "generic"];
export const QUESTION_TYPES: readonly QuestionType[] = [
  "input_text", "textarea", "input_file", "multi_value_single_select", "multi_value_multi_select", "date", "checkbox",
];
export const WIDGETS: readonly Widget[] = [
  "text", "textarea", "native_select", "radio_group", "checkbox", "checkbox_group", "react_select", "combobox_remote",
  "phone_intl", "file", "date_parts", "chosen", "dropdown_custom", "contenteditable", "unknown",
];

/**
 * Boards Greenhouse dont le formulaire vit sur le site de l'EMPLOYEUR (gabarit personnalisé) :
 * l'adresse `embed/job_app` de Greenhouse y répond 404. `{id}` = identifiant de l'annonce.
 * La recette de l'extension (`adapters/greenhouse-recipe.ts`) a une entrée par board d'ici.
 */
export const HOSTED_FORMS: ReadonlyMap<string, string> = new Map([
  ["janestreet", "https://www.janestreet.com/join-jane-street/apply/{id}/?gh_jid={id}"],
]);

/** Adresse du formulaire d'une annonce hébergée par l'employeur ; null : board ordinaire, ou identifiant qui n'est pas un numéro. */
export function hostedFormUrl(board: unknown, jobId: unknown): string | null {
  const template = typeof board === "string" ? HOSTED_FORMS.get(board) : undefined;
  return template && typeof jobId === "string" && /^\d{1,20}$/.test(jobId) ? template.replaceAll("{id}", jobId) : null;
}

/**
 * Formulaire Greenhouse d'une annonce désignée par `board/id` (voir `runJobRef`) : l'adresse
 * de l'employeur s'il héberge lui-même son formulaire, sinon le formulaire intégrable de
 * Greenhouse — servi par greenhouse.io même quand le board renvoie vers le site de
 * l'employeur (HRT, Databricks…), donc lisible par l'extension. Null : pas une annonce reconnue.
 */
export function greenhouseFormUrl(ref: string | null | undefined): string | null {
  const m = typeof ref === "string" ? /^([a-z0-9][a-z0-9_-]{0,63})\/(\d{1,20})$/i.exec(ref) : null;
  if (!m) return null;
  const [, board, id] = m;
  return hostedFormUrl(board, id) ?? `https://job-boards.greenhouse.io/embed/job_app?for=${board}&token=${id}`;
}

/** Le formulaire d'une annonce désignée par sa référence, quelle que soit sa plateforme ; null : référence inconnue. */
export function formUrlOfRef(ref: string | null | undefined): string | null {
  return greenhouseFormUrl(ref) ?? postingFromRef(ref)?.formUrl ?? null;
}

/**
 * Adresse du formulaire d'un poste (`dossier.job`, JSON de la base) : celle que le dossier a
 * retenue (`form_url`), sinon celle de l'employeur qui héberge son formulaire, sinon la
 * première du planificateur. Jamais autre chose qu'une adresse web.
 */
export function formUrlOf(job: Record<string, unknown> | null | undefined): string | null {
  const web = (v: unknown): string | null => (typeof v === "string" && /^https?:\/\//i.test(v) ? v : null);
  if (!job) return null;
  return web(job.form_url) ?? hostedFormUrl(job.board, job.gh_id) ?? web(Array.isArray(job.apply_urls) ? job.apply_urls[0] : null);
}

// Mêmes lectures que `board_and_id` (scraper/apply/greenhouse.py) : le worker et l'extension
// doivent désigner la même annonce.
const GH_ID_IN_URL = [/[?&]gh_jid=(\d+)/, /\/jobs\/(\d+)/, /\/apply\/(\d+)/, /[?&]token=(\d+)/];
const GH_BOARD_IN_URL = [/greenhouse\.io\/(?:embed\/job_app\?for=)?([a-z0-9_-]+)(?:\/jobs\/|&|$)/i, /job-boards\.greenhouse\.io\/([a-z0-9_-]+)\//i];
const GH_BOARD = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const GH_ID = /^\d{1,20}$/;

/**
 * Identité de l'annonce d'un remplissage : celle du dossier (`dossier.job`) dès qu'il en porte
 * une — le formulaire d'un dossier ne change jamais sous les réponses de la personne — sinon
 * celle de l'offre (source du catalogue, numéro dans son adresse). Un board et un numéro, rien
 * d'autre : le dossier est modifiable par son compte.
 */
export function runJobRef(
  job: Record<string, unknown> | null | undefined,
  offer: { source?: string | null; url?: string | null } | null | undefined,
): string | null {
  const first = (list: RegExp[], text: string): string | null => list.map((rx) => rx.exec(text)?.[1]).find(Boolean) ?? null;
  let board: unknown = job?.board;
  let id: unknown = job?.gh_id;
  // Hors Greenhouse : la référence porte sa plateforme (`lever:<société>/<identifiant>`, lib/ats.ts).
  // Le dossier d'abord ; un dossier d'une autre plateforme ne se relit jamais comme du Greenhouse.
  if (typeof job?.provider === "string" && job.provider !== "greenhouse" && board && id) {
    return postingFromRef(`${job.provider}:${String(board).toLowerCase()}/${String(id).toLowerCase()}`)?.ref ?? null;
  }
  if (!board || !id) {
    const elsewhere = postingOf(offer?.url ?? "");
    if (elsewhere) return elsewhere.ref;
  }
  if (!board || !id) {
    const url = offer?.url ?? "";
    const source = offer?.source ?? "";
    board = (source.startsWith("ats:greenhouse:") ? source.split(":").slice(2).join(":").trim() : "") || first(GH_BOARD_IN_URL, url);
    id = first(GH_ID_IN_URL, url);
  }
  return typeof board === "string" && typeof id === "string" && GH_BOARD.test(board) && GH_ID.test(id) ? `${board.toLowerCase()}/${id}` : null;
}

/** Questions par étape au-delà desquelles un relevé est refusé (Workday : ~60 par étape). */
export const MAX_SURVEY_QUESTIONS = 500;
/** Bornes des chaînes d'un relevé (caractères). */
const SURVEY_TEXT = { key: 200, label: 500, help: 1000, option: 300, group: MAX_SURVEY_GROUP, title: 200 } as const;

function isOneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === "string" && (list as readonly string[]).includes(v);
}

function record(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

const bounded = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/** Libellés d'une liste d'options : une chaîne, ou le `label` d'une option-objet — jamais sa `value`. */
function optionLabels(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .map((o) => (typeof o === "string" ? o : record(o)?.label))
    .filter((o): o is string => typeof o === "string" && o !== "")
    .map((o) => o.slice(0, SURVEY_TEXT.option));
}

function sanitizeQuestion(raw: unknown): SurveyQuestion | null {
  const q = record(raw);
  if (!q || typeof q.key !== "string" || q.key === "" || !isOneOf(QUESTION_TYPES, q.type)) return null;
  const labels = optionLabels(q.options);
  const tooMany = labels !== null && labels.length > MAX_SURVEY_OPTIONS;
  const optionsState: SurveyQuestion["optionsState"] = tooMany
    ? "truncated"
    : q.optionsState === "remote" || q.optionsState === "truncated"
      ? q.optionsState
      : labels && labels.length > 0
        ? "complete"
        : "none";
  const parent = record(q.dependsOn);
  return {
    key: q.key.slice(0, SURVEY_TEXT.key),
    label: bounded(q.label, SURVEY_TEXT.label),
    help: bounded(q.help, SURVEY_TEXT.help),
    type: q.type,
    widget: isOneOf(WIDGETS, q.widget) ? q.widget : "unknown",
    ...(optionsState === "complete" && labels ? { options: labels } : {}),
    optionsState,
    required: q.required === true,
    visible: q.visible !== false,
    group: typeof q.group === "string" ? q.group.slice(0, SURVEY_TEXT.group) : null,
    // La clé de la question parente seulement : sa réponse peut être sensible (voir SurveyQuestion).
    dependsOn: parent && typeof parent.key === "string" && parent.key !== "" ? { key: parent.key.slice(0, SURVEY_TEXT.key) } : null,
    prefilled: q.prefilled === true,
    from: (["api", "dom"] as const).filter((s) => Array.isArray(q.from) && q.from.includes(s)),
  };
}

/**
 * Relevé reçu de l'extension → relevé du contrat, ou null s'il n'en a pas la forme. Tout ce qui
 * n'est pas dans le contrat est jeté — une `value` en premier : un relevé reste en base, il ne
 * porte que la structure du formulaire. Deux questions de même clé : la première est gardée.
 */
export function sanitizeSurvey(raw: unknown): Survey | null {
  const s = record(raw);
  if (!s || !isOneOf(PROVIDERS, s.provider) || !Array.isArray(s.questions)) return null;
  if (s.questions.length > MAX_SURVEY_QUESTIONS) return null;
  const questions: SurveyQuestion[] = [];
  const seen = new Set<string>();
  for (const item of s.questions) {
    const q = sanitizeQuestion(item);
    if (!q) return null;
    if (seen.has(q.key)) continue;
    seen.add(q.key);
    questions.push(q);
  }
  const step = record(s.step) ?? {};
  const whole = (v: unknown, min: number, max: number): number | null =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
  return {
    provider: s.provider,
    step: {
      index: whole(step.index, 0, 1000) ?? 0,
      count: whole(step.count, 1, 30),
      title: typeof step.title === "string" ? step.title.slice(0, SURVEY_TEXT.title) : null,
    },
    questions,
  };
}

/* ------------------------------------------------------------------ */
/* Cases de consentement (spec § 7.5, migration 083)                   */
/* Une case n'est jamais cochée d'office : seulement par la règle que  */
/* la personne a écrite pour SON type. Le cerveau l'applique et laisse */
/* dans le dossier de quoi le relire (`attestation` : types, règle).   */
/* ------------------------------------------------------------------ */

/**
 * Les types de case, dans l'ordre de la spec et des réglages : les dix de la 083, puis l'accusé
 * de lecture (088, décision du 09/10) — « j'ai bien noté que… », presque toujours une liste à
 * UNE option.
 */
export const ATTESTATION_TYPES = [
  "truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool",
  "marketing", "background_check", "criminal_record", "sanctions", "non_compete",
  "acknowledgment",
] as const;
export type AttestationType = (typeof ATTESTATION_TYPES)[number];
/** Le choix de la personne pour un type. Pas de ligne en base = « ask ». */
export type AttestationChoice = "check" | "leave" | "ask";
export const ATTESTATION_CHOICES: readonly AttestationChoice[] = ["check", "ask", "leave"];

/** Nom d'un type et la case qui l'illustre (Réglages › Copilote, libellés de la spec § 7.5). */
export const ATTESTATION_LABELS: Record<AttestationType, { title: string; example: string }> = {
  truthfulness: { title: "Informations exactes", example: "Je certifie que ces informations sont exactes." },
  privacy_notice: { title: "Politique de confidentialité lue", example: "J'ai lu la politique de confidentialité." },
  data_processing: { title: "Traitement de mes données", example: "J'accepte que mes données soient traitées pour cette candidature." },
  data_retention: { title: "Garder mon dossier", example: "Conserver ma candidature pour d'autres postes." },
  talent_pool: { title: "Vivier", example: "Rejoindre la communauté de talents, être recontacté." },
  marketing: { title: "Communications", example: "Recevoir des offres et des nouvelles par e-mail." },
  background_check: { title: "Vérification d'antécédents", example: "J'accepte une vérification de mes antécédents." },
  criminal_record: { title: "Casier", example: "Je déclare ne pas avoir été condamné." },
  sanctions: { title: "Sanctions", example: "Je ne suis visé par aucune sanction ni restriction d'exportation." },
  non_compete: { title: "Non-concurrence", example: "Je ne suis lié par aucune clause de non-concurrence." },
  acknowledgment: { title: "Accusés de lecture", example: "J'ai bien noté que je ne peux postuler qu'à un seul poste." },
};

/** Ce que le cerveau a noté d'une case (JSON `attestation` du champ). */
interface ConsentJournal {
  types: AttestationType[];
  /** La règle appliquée : l'accord (« cocher ») ou le refus (« laisser »). */
  rule?: "check" | "leave";
  /** Cochée, la case vaut accord — ou refus (« cochez pour ne pas recevoir… »). */
  sense?: "accept" | "refuse";
  /** Pourquoi elle est posée à la personne. */
  ask?: "unknown" | "foreign" | "unclear" | "no_rule";
  clause?: string;
}

function consentJournal(f: DossierField): ConsentJournal | null {
  const raw = f.extras?.attestation;
  if (f.kind !== "attestation" || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const j = raw as Record<string, unknown>;
  const types = Array.isArray(j.types) ? j.types.filter((t): t is AttestationType => isOneOf(ATTESTATION_TYPES, t)) : [];
  return {
    types,
    ...(j.rule === "check" || j.rule === "leave" ? { rule: j.rule } : {}),
    ...(j.sense === "refuse" ? { sense: "refuse" as const } : { sense: "accept" as const }),
    ...(isOneOf(["unknown", "foreign", "unclear", "no_rule"] as const, j.ask) ? { ask: j.ask } : {}),
    ...(typeof j.clause === "string" && /^[\p{L} '-]{1,40}$/u.test(j.clause) ? { clause: j.clause } : {}),
  };
}

/**
 * La case est-elle cochée, telle que le dossier la porte ? Case : vrai. Liste à une option :
 * cette option — dans une liste (choix multiple) ou telle quelle (choix unique).
 */
const isTicked = (v: DossierField["value"]): boolean => v === true || (Array.isArray(v) && v.length > 0) || (typeof v === "string" && v !== "");

/**
 * La règle de la personne s'est appliquée à cette case : le cerveau en a laissé la trace
 * (au moins un type reconnu, et « cocher » ou « laisser »), et elle n'y a pas touché depuis.
 * Sans cette trace, une case cochée dans le dossier n'est JAMAIS écrite par le copilote.
 */
function ruledConsent(f: DossierField): (ConsentJournal & { rule: "check" | "leave" }) | null {
  const j = consentJournal(f);
  return j && j.rule && j.types.length > 0 && !f.edited ? (j as ConsentJournal & { rule: "check" | "leave" }) : null;
}

/** Elle a décoché la case elle-même (panneau ou page) : c'est sa décision, plus rien à lui demander. */
const untickedByPerson = (f: DossierField): boolean => f.kind === "attestation" && f.edited === true && !isTicked(f.value);

/** « ta règle « garder mon dossier » », « tes règles « a » et « b » ». */
function rulesText(types: AttestationType[]): string {
  const names = types.map((t) => `« ${ATTESTATION_LABELS[t].title.toLocaleLowerCase("fr")} »`);
  if (names.length === 1) return `ta règle ${names[0]}`;
  return `tes règles ${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
}

/** Pourquoi une case de consentement est posée à la personne, en clair. */
function consentNote(f: DossierField): string {
  const j = consentJournal(f);
  const head = "Case de consentement — à toi.";
  if (j?.ask === "unknown") return `${head} Je ne la reconnais pas.`;
  if (j?.ask === "foreign") return `${head} Elle engage aussi à autre chose${j.clause ? ` : ${j.clause}` : ""}.`;
  if (j?.ask === "unclear") return `${head} Je ne sais pas si la cocher accepte ou refuse.`;
  if (j?.ask === "no_rule" && j.types.length === 1) return `${head} Ta règle ${rulesText(j.types).slice("ta règle ".length)} est sur « me demander ».`;
  if (j?.ask === "no_rule" && j.types.length > 1) return `${head} Une de ${rulesText(j.types)} est sur « me demander ».`;
  return "Case de consentement — à toi de la cocher dans la page.";
}

/**
 * Cette option est-elle une façon de NE PAS répondre (« I don't wish to answer », « Decline to
 * self-identify », « Prefer not to say ») ? Même motif que le cerveau (`_DECLINE_RX`,
 * scraper/apply/profile.py). Dans un choix multiple, elle ne va avec aucune autre réponse.
 */
export function declines(option: string): boolean {
  return /decline|prefer not|(do not|don.?t) wish|(do not|don.?t) want|not to (say|answer|disclose)|choose not/i.test(option);
}

/** Sensible OUVERT : sa réponse ne vit pas en base (profil local, coffre de l'extension). */
function isOpenSensitive(f: DossierField): boolean {
  return f.kind === "sensitive" && !isClosedSensitive(f);
}

/** Pourquoi un champ est « à toi » — la première raison qui vaut, dans l'ordre de la spec. */
type YouReason = "write_failed" | "no_driver" | "attestation" | "local" | "no_answer" | "no_file";

function youReason(d: Dossier, f: DossierField): YouReason | null {
  // Un champ dont l'écriture n'a pas pris est à la personne, quelle que soit sa source (§ 7.4).
  if (d.runner?.fields?.[f.key]?.write === "failed") return "write_failed";
  // Un contrôle que le copilote ne sait pas piloter (lieu à suggestions, sélecteur de date) : rien
  // n'y est écrit, la question est à la personne — jamais comptée comme remplie.
  if (d.runner?.fields?.[f.key]?.write === "skipped" && d.runner.fields[f.key]?.writeReason === "no_driver") return "no_driver";
  // Une case de consentement est à la personne, sauf si SA règle s'y est appliquée (083) ou
  // si elle l'a décochée elle-même.
  if (f.kind === "attestation") return ruledConsent(f) || untickedByPerson(f) ? null : "attestation";
  if (isOpenSensitive(f)) return "local";
  if (f.kind === "sensitive") return isEmptyValue(sensitiveValue(f)) ? "no_answer" : null;
  if (f.kind === "file") return isEmptyValue(f.value) && !f.filename ? "no_file" : null;
  return isEmptyValue(f.value) ? "no_answer" : null;
}

/**
 * État d'un champ (spec § 7.4), déduit du dossier — jamais déclaré par un modèle. « À toi » :
 * rien à écrire, ou réservé à la personne. « Sûr » : sa propre valeur, un fait du profil en
 * correspondance exacte, SA réponse sensible fermée, un document. Tout le reste est « à
 * vérifier » — un texte rédigé toujours, tant qu'il n'est pas d'elle.
 */
export function fieldState(d: Dossier, f: DossierField): FieldState {
  if (youReason(d, f)) return "you";
  // Un document est sûr (c'est le sien, dans le champ qui le demande) — sauf quand le cerveau le
  // dit « à valider » : sur un formulaire inconnu, rien de ce qui s'écrit n'est tenu pour sûr.
  if (f.kind === "file" && f.flag === "a_valider" && !f.edited) return "check";
  // Une réponse sensible fermée que le cerveau dit de confiance « moyenne » : elle n'est pas sa
  // réponse à cette question, mais une lecture de ce qu'elle a déclaré ailleurs (droit au
  // travail tiré de ses « Pays sans / avec visa », `apply/work_rights.py`) — à relire.
  if (f.kind === "sensitive" && f.confidence === "medium" && !f.edited) return "check";
  if (f.kind === "sensitive" || f.kind === "file" || f.kind === "attestation" || f.edited) return "sure";
  if (f.kind === "free_text") return "check";
  return f.confidence === "high" && f.flag !== "a_valider" ? "sure" : "check";
}

/** Classe d'une question : celle que le cerveau a posée, sinon déduite de la nature du champ. */
export function fieldClass(f: DossierField): FieldClass {
  if (f.cls) return f.cls;
  if (f.kind === "attestation") return "attestation";
  if (f.kind === "free_text") return "free_text";
  if (f.kind === "sensitive") return (f.profileKey ?? "").startsWith("eeo") ? "eeo" : "work_auth";
  return "plain";
}

/** Faits du profil, nommés pour la personne (chemins de `_ROLE_BY_SOURCE`, scraper/apply/planner.py). */
const PROFILE_FACTS: Record<string, string> = {
  "identity.first_name": "prénom",
  "identity.last_name": "nom",
  "identity.email": "e-mail",
  "identity.university_email": "e-mail universitaire",
  "identity.phone": "téléphone",
  "identity.city": "ville",
  "identity.country": "pays",
  "links.linkedin": "LinkedIn",
  "links.github": "GitHub",
  "links.website": "site web",
  "documents.cv_general": "CV",
  "documents.cover_letter": "lettre de motivation",
  "education.school": "école",
  "education.field": "majeure",
  "skills.programming_languages": "langages de programmation",
  research: "recherche et publications",
  "education.degree": "diplôme",
  "education.graduation_year": "année de fin d'études",
  "education.start_year": "année de début d'études",
  "education.high_school_year": "année du bac",
  "education.high_school": "lycée",
  "education.high_school_country": "pays du lycée",
  "education.gpa": "moyenne",
  "education.start_month": "mois de début d'études",
  "education.graduation_month": "mois de fin d'études",
  "education.degree_timeline": "calendrier du diplôme",
  "employment.current": "employeur actuel",
  spoken_languages: "langues",
  role_preference: "préférence de rôle",
  "documents.transcript": "relevé de notes",
  "availability.earliest_start": "date de début",
  "availability.relocation": "mobilité",
  "availability.semester_end": "fin du semestre",
  "availability.next_semester_start": "reprise des cours",
  "application.heard_from": "source de tes offres",
  "application.relative_at_employer": "proche chez l'employeur",
};

/** Source d'un texte écrit pour la question posée, depuis la banque et le profil (`planner._compose`). */
const COMPOSED = "(rédigé)";

/** D'où vient la réponse d'un champ, en clair (dépliage du champ dans le panneau). */
export function sourceLabel(f: DossierField): string {
  // Une case de consentement dit QUELLE règle de la personne a joué, et dans quel sens.
  const ruled = ruledConsent(f);
  if (ruled) {
    if (ruled.rule === "check" && isTicked(f.value)) return `cochée · ${rulesText(ruled.types)}`;
    return `laissée décochée · ${rulesText(ruled.types)}${ruled.rule === "check" ? " (la cocher refuserait)" : ""}`;
  }
  if (untickedByPerson(f)) return "décochée par toi";
  // « ben » : la source que le planificateur donne à une case d'attestation.
  if (f.edited || f.source === "user" || f.source === "ben") return "toi";
  const [head, ...rest] = f.source.split(":");
  const tail = rest.join(":");
  if (f.kind === "sensitive") {
    return `profil local · ${fieldClass(f) === "eeo" ? "question démographique" : "droit au travail"}`;
  }
  if (head === "profile") return PROFILE_FACTS[tail] ? `profil · ${PROFILE_FACTS[tail]}` : "profil";
  // « (rédigé) » : écrit pour cette question par le modèle, depuis sa banque et son profil (point 35).
  if (head === "answers" && tail === COMPOSED) return "rédigé depuis ta banque et ton profil";
  if (head === "answers") return tail && !tail.startsWith("(") ? `banque de réponses · ${tail}` : "aucune source";
  if (head === "alias") return "alias du profil";
  if (head === "memory") return "mémoire";
  // Une réponse qu'elle a demandé de retenir (`copilot_answer`, scraper/apply/retained.py).
  if (head === "retained") return "ta réponse retenue";
  // Un choix du modèle dans une liste (vérifié par le cerveau), ou son refus de choisir.
  if (f.source === "llm:choice") return "choisi par Kairo";
  if (f.source === "llm:none") return "aucune source";
  if (head === "llm") return "brouillon";
  if (head === "assumed") return "hypothèse";
  // Une question que seule la page pose, sans valeur : rien n'a été « déjà rempli ».
  if (head === "page") return f.kind === "attestation" || isEmptyValue(f.value) ? "aucune source" : "page · déjà rempli par le site";
  return "aucune source";
}

/** Une question de diversité que la personne n'a pas (encore) réglée : jamais répondue à sa place. */
const DIVERSITY_UNANSWERED = "Pas de réponse enregistrée. Réponds ici, ou une fois pour toutes dans Kairo › Réglages › Questions de diversité.";

/** Ce qu'il reste à faire sur un champ « à toi » : factuel, sans alerte ni reproche. */
const YOU_NOTES: Record<YouReason, string> = {
  write_failed: "Écriture ratée — à toi.",
  no_driver: "Kairo ne sait pas encore écrire dans ce champ — à toi, dans la page.",
  attestation: "Case de consentement — à toi de la cocher dans la page.",
  local: "Réponse gardée hors de Kairo : saisis-la dans la page.",
  no_answer: "Pas de réponse dans ton profil.",
  no_file: "Pas de document dans ton profil : joins-le dans la page.",
};

/**
 * Réponse à écrire dans la page. Rien pour ce qui n'appartient qu'à la personne : un sensible
 * ouvert ne quitte pas l'appareil (le dossier n'en porte qu'une note d'avant, jamais montrée) et
 * une case de consentement ne se coche pas à sa place. Un document voyage par son nom.
 */
function panelValue(f: DossierField): FieldValue {
  // Une case : ce que SA règle a décidé (ou son propre refus) — sinon rien, jamais « cochée ».
  if (f.kind === "attestation") return ruledConsent(f) && (typeof f.value === "boolean" || Array.isArray(f.value) || typeof f.value === "string") ? f.value : false;
  if (f.kind === "sensitive") return isClosedSensitive(f) ? sensitiveValue(f) : "";
  if (f.kind === "file") return f.filename ?? (typeof f.value === "string" ? (f.value.split("/").pop() ?? "") : "");
  return f.value;
}

const MAX_WHY_CHARS = 400;
const MAX_CHOICES = 3;

/** La raison écrite par le cerveau pour ce champ (`advice.why`) : un texte court, ou rien. */
function adviceWhy(f: DossierField): string | null {
  const raw = (f.extras?.advice as Record<string, unknown> | undefined)?.why;
  const text = typeof raw === "string" ? raw.trim() : "";
  return text !== "" && text.length <= MAX_WHY_CHARS ? text : null;
}

/** Pourquoi un champ est « à vérifier » : les mots du cerveau, sinon ce que sa source en dit. */
function checkReason(f: DossierField): string {
  const written = adviceWhy(f);
  if (written) return written;
  if (f.kind === "free_text") return "Texte rédigé depuis ta banque de réponses : relis-le.";
  if (f.source === "llm:choice") return "Choisi par Kairo d'après ton profil et l'offre : vérifie.";
  if (f.source === "memory") return "Même réponse que sur une autre de tes candidatures : vérifie.";
  if (f.source.startsWith("profile:")) return "Tiré de ton profil, mais la question ne le demande pas mot pour mot : vérifie.";
  return "Réponse déduite, pas reprise telle quelle de ton profil : vérifie.";
}

/** Un champ qu'une solution a le droit de changer d'un clic : ordinaire, jamais sensible ni case ni document. */
const choosable = (f: DossierField | undefined): f is DossierField =>
  !!f && (f.kind === "known" || f.kind === "choice" || f.kind === "unknown");

/**
 * Sur un champ SANS liste, la seule réponse qu'un clic écrit : une façon de dire « rien »
 * (« N/A », « None »), celle du formulaire quand il en donne une (scraper/apply/research.py) —
 * jamais un texte, que rien ne garantit.
 */
const NOTHING_ANSWER = /^(n\/?a|none|not applicable)$/i;

/** Où compléter le profil quand il ne répond pas (`advice.add`, posé par le cerveau). */
const ADD_LINKS = {
  publication: { label: "Ajouter une publication", path: `/reglages#${RESEARCH_ANCHOR}` },
  work: { label: "Ajouter un travail de recherche", path: `/reglages#${RESEARCH_ANCHOR}` },
} as const satisfies Record<string, { label: string; path: string }>;

function addLink(f: DossierField): Pick<PanelField, "add"> {
  const raw = (f.extras?.advice as Record<string, unknown> | undefined)?.add;
  if (!choosable(f) || typeof raw !== "string" || !Object.hasOwn(ADD_LINKS, raw)) return {};
  return { add: { ...ADD_LINKS[raw as keyof typeof ADD_LINKS] } };
}

/**
 * Les autres réponses que le cerveau propose pour ce champ (`advice.choices`) — seulement
 * celles qui s'écrivent : une option de la liste du champ — sur un champ sans liste, une façon
 * de dire « rien » (`NOTHING_ANSWER`) —, différente de la réponse en place.
 * Un champ lié (`also`) qui n'existe pas, n'est pas ordinaire ou n'a pas cette option est
 * retiré de la solution, qui reste proposée sans lui.
 */
function adviceChoices(d: Dossier, f: DossierField): FieldChoice[] {
  const raw = (f.extras?.advice as Record<string, unknown> | undefined)?.choices;
  if (!Array.isArray(raw) || !choosable(f)) return [];
  const options = fieldOptions(d, f);
  const byKey = new Map(d.fields.map((x) => [x.key, x]));
  const out: FieldChoice[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { label, value, also } = item as Record<string, unknown>;
    if (typeof label !== "string" || label.trim() === "" || label.length > 200) continue;
    if (typeof value !== "string" || value === "" || value === f.value || out.some((c) => c.value === value)) continue;
    if (options.length > 0 ? !options.includes(value) : !NOTHING_ANSWER.test(value)) continue;
    const linked = Object.entries(also && typeof also === "object" ? (also as Record<string, unknown>) : {}).filter(
      (pair): pair is [string, string] => {
        const other = byKey.get(pair[0]);
        return typeof pair[1] === "string" && pair[0] !== f.key && choosable(other) && fieldOptions(d, other).includes(pair[1]);
      },
    );
    out.push({ label: label.trim(), value, ...(linked.length ? { also: Object.fromEntries(linked) } : {}) });
    if (out.length === MAX_CHOICES) break;
  }
  return out;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "").slice(0, 20) : []);

/** Indices d'écriture d'un champ (`hints` du dossier, écrit par le worker) — rien pour un sensible. */
function writeHints(f: DossierField): Pick<PanelField, "hints"> {
  const raw = f.extras?.hints;
  if (f.kind === "sensitive" || !raw || typeof raw !== "object") return {};
  const { variants, country_names: countryNames } = raw as Record<string, unknown>;
  const hints = {
    ...(strings(variants).length ? { variants: strings(variants) } : {}),
    ...(strings(countryNames).length ? { countryNames: strings(countryNames) } : {}),
  };
  return Object.keys(hints).length ? { hints } : {};
}

/** Un exercice à faire (`task` du dossier, posé par le worker) : sa durée annoncée, bornée à un jour. */
function taskOf(f: DossierField): Pick<PanelField, "task"> {
  const raw = f.extras?.task as { minutes?: unknown } | undefined;
  if (!raw || typeof raw !== "object" || f.kind === "sensitive") return {};
  const m = raw.minutes;
  return { task: { minutes: typeof m === "number" && Number.isInteger(m) && m > 0 && m <= 1440 ? m : null } };
}

/** Contrôles à écrire avec le champ (`mirrors` du dossier, posé par le worker) — rien pour un sensible. */
function writeMirrors(f: DossierField): Pick<PanelField, "mirrors"> {
  const mirrors = f.kind === "sensitive" ? [] : strings(f.extras?.mirrors);
  return mirrors.length ? { mirrors } : {};
}

/* ------------------------------------------------------------------ */
/* « Retenir pour mes prochaines candidatures » (décision du 13/10)    */
/* Le copilote ne devine plus un fait sur la personne : il le demande. */
/* Ce qu'elle répond, et demande de garder, répond à la même question  */
/* la fois suivante (`copilot_answer`, migration 116).                 */
/* ------------------------------------------------------------------ */

/** Une ligne de `copilot_answer`, telle que l'app l'écrit sous le jeton de la personne. */
export interface RetainedRow {
  /** '' : vaut pour toutes ses candidatures ; sinon le nom de l'employeur (le cerveau le compare normalisé). */
  scope: string;
  /** La question, normalisée : la clé de la ligne. */
  question: string;
  label: string;
  value: string | string[];
  /** La liste du formulaire à ce moment-là ; null : un champ libre. */
  options: string[] | null;
  /** Le fait du profil que la question demandait, si une réponse retenue peut le compléter. */
  profile_key: string | null;
}

/** Faits du profil qu'une réponse retenue peut compléter (miroir de `_FACTS`, scraper/apply/retained.py). */
const RETAINED_FACTS: readonly string[] = [
  "education.start_month", "education.graduation_month", "education.start_year", "education.graduation_year",
  "education.high_school_year", "education.high_school", "education.high_school_country", "employment.current", "application.heard_from",
];
/**
 * Ce qu'aucune réponse retenue ne porte : diversité, identité, droit au travail — ces réponses
 * ne vivent que chiffrées, dans le profil candidat. Même garde que la base (migration 116).
 */
const NEVER_RETAINED = /(authori[sz]|eligib\w* to work|(right|permit|permission|permitted|allowed|entitled) to work|legally (able|eligible|entitled|permitted|allowed)|work (permit|visa|status)|sponsor|\bvisa\b|citizen|nationalit|immigra|asylum|refugee|green card|residen(ce|cy|t) (permit|status)|permanent resident|passport|national id|social security|\bgender\b|\bsexe?\b|pronoun|\b(fe)?male\b|\b(wo)?m[ae]n\b|non[- ]binary|transgender|lgbt|orientation|\brace\b|ethnic|hispanic|latin[oax]\b|person of colou?r|minorit|underrepresent|\bidentify as\b|veteran|military|disabilit|handicap|religio|marital|date of birth|birth ?date|\bage\b|pregnan|criminal|convict|felon|\beeo\b)/i;
const MAX_RETAINED_CHARS = 2000;
const MAX_RETAINED_ITEMS = 50;

/** Une question, normalisée (accents, casse, ponctuation) : même forme que le cerveau (`profile.normalize`). */
export function questionKey(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * La ligne à garder pour ce champ, ou null s'il ne se retient pas. Se retient : une réponse
 * qu'ELLE a donnée (saisie ou corrigée) à une question ordinaire — jamais un fait venu du
 * profil ou une proposition qu'elle n'a pas faite sienne, jamais une réponse sensible, une case
 * de consentement, un document ni un texte rédigé, jamais ce que son libellé garde.
 */
export function retainRow(d: Dossier, f: DossierField | undefined): RetainedRow | null {
  if (!f || !f.edited || fieldClass(f) !== "plain" || (f.kind !== "known" && f.kind !== "choice")) return null;
  if (f.type === "input_file" || f.type === "checkbox" || NEVER_RETAINED.test(f.label)) return null;
  const given = (Array.isArray(f.value) ? f.value : typeof f.value === "string" ? [f.value] : []).map((v) => v.trim()).filter(Boolean);
  if (given.length === 0 || given.length > MAX_RETAINED_ITEMS || given.some((v) => v.length > MAX_RETAINED_CHARS)) return null;
  const question = questionKey(f.label).slice(0, 500);
  if (!question) return null;
  // Propre à l'employeur (posé par le cerveau) : rattachée à lui, ou pas retenue du tout.
  const own = f.extras?.scope === "employer";
  const scope = own ? (d.job.company ?? "").trim().slice(0, 120) : "";
  if (own && !questionKey(scope)) return null;
  const listed = SELECT_TYPES.has(f.type);
  const fact = f.source.startsWith("profile:") ? f.source.slice("profile:".length) : "";
  return {
    scope,
    question,
    label: f.label.slice(0, 500),
    value: Array.isArray(f.value) ? given : given[0],
    options: listed ? fieldOptions(d, f).slice(0, MAX_SURVEY_OPTIONS) : null,
    profile_key: !own && RETAINED_FACTS.includes(fact) ? fact : null,
  };
}

/** Quand ce champ a été retenu (JSON `retained_at`), s'il l'a été. */
const retainedAt = (f: DossierField): string | null => (typeof f.extras?.retained_at === "string" ? f.extras.retained_at : null);

/**
 * La ligne de `copilot_answer` que ce champ a fait retenir, s'il est marqué « retenu » ; null
 * sinon. Quand sa réponse change, c'est cette ligne qu'il faut oublier : elle ne dit plus ce
 * que la personne répond, et serait rejouée « sûre » sur ses autres candidatures.
 */
export function keptRow(d: Dossier, f: DossierField | undefined): RetainedRow | null {
  return f && retainedAt(f) ? retainRow(d, f) : null;
}

/** Les clés supplémentaires d'un champ, sans la marque « retenue ». */
const notRetained = (f: DossierField): Record<string, unknown> => Object.fromEntries(Object.entries(f.extras ?? {}).filter(([k]) => k !== "retained_at"));

/** Ce que le panneau montre de la rétention d'un champ. */
function retainView(d: Dossier, f: DossierField): Pick<PanelField, "retain" | "retainFor"> {
  const row = retainRow(d, f);
  if (!row) return {};
  return { retain: retainedAt(f) ? "kept" : "offer", ...(row.scope && d.job.company ? { retainFor: d.job.company } : {}) };
}

/**
 * Note dans le dossier que la réponse de ce champ est retenue (`at`), ou ne l'est plus (null).
 * Sans effet (même dossier rendu) sur un champ qui ne se retient pas.
 */
export function withRetained(d: Dossier, key: string, at: string | null): Dossier {
  const f = d.fields.find((x) => x.key === key);
  if (!f || !retainRow(d, f) || retainedAt(f) === at) return d;
  const rest = notRetained(f);
  return { ...d, fields: d.fields.map((x) => (x === f ? { ...x, extras: at ? { ...rest, retained_at: at } : rest } : x)) };
}

/** Les champs du dossier tels que le panneau et le script de page les reçoivent (hors cachés). */
export function panelFields(d: Dossier): PanelField[] {
  return d.fields
    .filter((f) => f.kind !== "hidden")
    .map((f): PanelField => {
      const report = d.runner?.fields?.[f.key];
      const reason = youReason(d, f);
      const open = isOpenSensitive(f);
      const rank = f.extras?.rank;
      const state = fieldState(d, f);
      // Rien dans le profil : le cerveau dit QUOI manque (ou pourquoi il n'a pas choisi).
      const unanswered = reason === "no_answer" ? adviceWhy(f) : null;
      // « À toi » faute de réponse dans le profil : ce qui se règle d'un clic (dire « rien », une option).
      const choices = state === "check" || reason === "no_answer" ? adviceChoices(d, f) : [];
      return {
        key: f.key,
        surveyKey: f.surveyKey ?? null,
        label: f.label,
        type: f.type,
        kind: f.kind,
        cls: fieldClass(f),
        widget: isOneOf(WIDGETS, f.widget) ? f.widget : null,
        required: f.required,
        step: f.step ?? 0,
        state,
        value: panelValue(f),
        options: open ? [] : fieldOptions(d, f),
        source: f.edited ? "user" : f.source,
        sourceLabel: sourceLabel(f),
        note:
          reason === "attestation" ? consentNote(f)
          : reason === "no_answer" && !unanswered && isClosedSensitive(f) && fieldClass(f) === "eeo" ? DIVERSITY_UNANSWERED
          : reason ? (unanswered ?? YOU_NOTES[reason])
          : null,
        ...(state === "check" ? { why: checkReason(f) } : {}),
        ...(choices.length ? { choices } : {}),
        ...addLink(f),
        ...(reason === "no_answer" && !f.required && f.kind !== "sensitive" ? { optional: true as const } : {}),
        reviewedAt: f.reviewedAt ?? null,
        write: report?.write ?? null,
        writeReason: report?.writeReason ?? null,
        editable: !open && f.kind !== "file" && f.kind !== "attestation",
        local: open,
        ...retainView(d, f),
        ...(ruledConsent(f)?.rule === "check" && isTicked(f.value) ? { uncheck: true as const } : {}),
        ...writeHints(f),
        ...writeMirrors(f),
        ...(f.extras?.decides === true ? { decides: true as const } : {}),
        ...(f.extras?.withdrawn === true && isEmptyValue(f.value) ? { withdrawn: true as const } : {}),
        ...taskOf(f),
        ...(wholeIn(rank, 0, MAX_SURVEY_QUESTIONS) ? { rank } : {}),
        ...(f.kind !== "sensitive" && report?.write === "ok" && report.chosen && report.chosen !== f.value ? { shown: report.chosen } : {}),
      };
    });
}

/** Compteurs d'un remplissage. « Pas encore relu » : à vérifier, écrit dans la page, sans geste de la personne (§ 9.5). */
export function runCounts(fields: PanelField[]): RunCounts {
  const count = (state: FieldState) => fields.filter((f) => f.state === state).length;
  const optional = fields.filter((f) => f.optional).length;
  return {
    fields: fields.length,
    sure: count("sure"),
    check: count("check"),
    you: count("you") - optional,
    unreviewed: fields.filter((f) => f.state === "check" && f.write === "ok" && f.reviewedAt === null).length,
    optional,
  };
}

/**
 * Envoi automatique (réglage du compte, éteint par défaut ; pas construit en S1) : un formulaire
 * qui porte une réponse CHOISIE PAR LE MODÈLE et pas encore relue ne part jamais tout seul —
 * c'est la relecture humaine qui justifie de laisser le modèle proposer sur tout (décision de
 * Ben du 09/10). Rend la raison à montrer dans le panneau ; null : rien ne retient l'envoi ici.
 */
export function autoSubmitBlocker(fields: PanelField[]): string | null {
  const waiting = fields.filter(
    (f) => f.surveyKey !== null && f.state === "check" && f.reviewedAt === null && (f.source === "llm:choice" || f.source === "memory" || f.source === `answers:${COMPOSED}`),
  ).length;
  if (waiting === 0) return null;
  return waiting === 1
    ? "Envoi automatique suspendu : 1 réponse choisie par Kairo attend ta relecture."
    : `Envoi automatique suspendu : ${waiting} réponses choisies par Kairo attendent ta relecture.`;
}

/** Tâche du cerveau, telle que la base la montre à la personne (`copilot_task`). */
export interface BrainTask {
  status: string;
  createdAt: string;
  startedAt: string | null;
}

/** Au-delà, une tâche en file qu'aucun worker n'a prise veut dire : le worker ne répond pas. */
export const BRAIN_WAIT_MS = 20_000;

/** Le cerveau pour ce remplissage : une tâche vraiment en route l'emporte sur une tâche qui attend. */
export function brainStatus(tasks: BrainTask[], now: number): BrainStatus {
  const stalled = (t: BrainTask) =>
    t.status === "waiting" || (t.status === "queued" && t.startedAt === null && now - Date.parse(t.createdAt) > BRAIN_WAIT_MS);
  const open = tasks.filter((t) => t.status === "queued" || t.status === "running" || t.status === "waiting");
  if (open.some((t) => !stalled(t))) return "pending";
  return open.length > 0 ? "waiting" : "idle";
}

/** La dernière tâche d'un remplissage, telle que la base la garde (`copilot_task`). */
export interface BrainOutcome {
  status: string;
  /** `<code> : <phrase>` pour une tâche refusée (scraper/copilot_worker.py). */
  message: string | null;
  /** Résumé chiffré d'une tâche aboutie ; `budget` y dit si le modèle a pu servir. */
  result: unknown;
}

const BUDGET_NOTICES: readonly BrainNotice[] = ["quota", "spend_cap", "global_cap", "unavailable", "subscription", "mac_unreachable"];
const FAILURE_NOTICES: readonly BrainNotice[] = ["no_profile", "unsupported", "form_mismatch"];

/** Ce que la dernière tâche dit à la personne ; null : rien (en cours, aboutie dans son budget, à reprendre). */
export function brainNotice(last: BrainOutcome | null): BrainNotice | null {
  if (!last) return null;
  if (last.status === "failed") {
    const code = /^([a-z_]+) :/.exec(last.message ?? "")?.[1] ?? "";
    // Le dossier changeait sous le worker : le relevé suivant reprend, rien à annoncer.
    if (code === "busy") return null;
    return FAILURE_NOTICES.find((n) => n === code) ?? "failed";
  }
  if (last.status !== "done") return null;
  const budget = (last.result as { budget?: unknown } | null)?.budget;
  return BUDGET_NOTICES.find((n) => n === budget) ?? null;
}

/** Rapport où le copilote note ses écritures : celui de l'essai à blanc s'il existe, sinon le sien. */
function reportOf(d: Dossier, at: string): RunnerReport {
  return d.runner ?? { at, ok: false, captcha: false, mode: "copilot", fields: {} };
}

function withReport(d: Dossier, key: string, at: string, change: (r: RunnerFieldReport) => RunnerFieldReport): Dossier {
  const report = reportOf(d, at);
  return { ...d, runner: { ...report, fields: { ...report.fields, [key]: change(report.fields[key] ?? { status: "filled" }) } } };
}

/** Résultats d'écriture de l'extension, fusionnés dans le rapport par champ. Clé inconnue ou cachée : ignorée. */
export function withWrites(d: Dossier, writes: NonNullable<RunPatch["writes"]>, at: string): Dossier {
  const known = new Map(d.fields.filter((f) => f.kind !== "hidden").map((f) => [f.key, f]));
  return Object.entries(writes)
    .filter(([key]) => known.has(key))
    .reduce(
      (acc, [key, w]) =>
        withReport(acc, key, at, (r) => ({
          ...r,
          write: w.write,
          writeReason: w.write === "ok" ? undefined : w.reason,
          // Champ sensible : le rapport ne garde que le statut, rien qui trahisse la réponse.
          ...(w.write === "ok" && w.chosen && known.get(key)!.kind !== "sensitive" ? { chosen: w.chosen } : {}),
        })),
      d,
    );
}

/** « Ok » de la personne sur un champ à vérifier. Sans effet (même dossier rendu) sur tout autre champ. */
export function withReview(d: Dossier, key: string, at: string): Dossier {
  const f = d.fields.find((x) => x.key === key);
  if (!f || f.kind === "hidden" || f.reviewedAt || fieldState(d, f) !== "check") return d;
  return { ...d, fields: d.fields.map((x) => (x === f ? { ...x, reviewedAt: at } : x)) };
}

const MAX_ANSWER_CHARS = 20_000;
const MAX_ANSWER_ITEMS = 200;

/** Pourquoi une correction est refusée, en clair ; null : elle est recevable. */
export function correctionRefusal(f: DossierField | undefined, value: unknown): string | null {
  if (!f) return "Ce champ n'est pas dans le dossier.";
  if (f.kind === "hidden") return "Ce champ ne se corrige pas.";
  // Une case de consentement ne se COCHE jamais par ici : seulement par la règle de la personne
  // (le cerveau), ou par son geste dans la page. La décocher quand sa règle l'a cochée, oui.
  if (f.kind === "attestation") {
    const unticks = value === false || value === "" || (Array.isArray(value) && value.length === 0);
    return unticks && ruledConsent(f)?.rule === "check" && isTicked(f.value) ? null : "Cette case se coche dans la page, par toi.";
  }
  if (isOpenSensitive(f)) return "Cette réponse reste hors de Kairo : saisis-la dans la page.";
  if (f.kind === "file") return "Un document se joint dans la page.";
  const text = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
  const fits =
    f.type === "multi_value_multi_select"
      ? Array.isArray(value) && value.length <= MAX_ANSWER_ITEMS && value.every((v) => text(v, 500))
      : typeof value === "boolean"
        ? f.type === "checkbox" || typeof f.value === "boolean"
        : text(value, MAX_ANSWER_CHARS);
  return fits ? null : "Cette réponse n'a pas la forme attendue.";
}

/**
 * Correction par la personne, dans le panneau ou dans la page : la valeur devient la sienne
 * (jamais écrasée ensuite), le champ est relu, et l'ancienne écriture ne dit plus rien de la
 * nouvelle valeur. Une réponse à un sensible fermé est une option du formulaire, ou rien.
 * Renvoyer la valeur déjà là n'est pas une correction : c'est un « ok ».
 * À appeler après `correctionRefusal`.
 */
export function withCorrection(d: Dossier, key: string, value: FieldValue, where: "panel" | "page", at: string): Dossier {
  const f = d.fields.find((x) => x.key === key);
  if (!f) return d;
  if (JSON.stringify(f.value) === JSON.stringify(value)) return withReview(d, key, at);
  // (Une réponse retenue puis changée n'est plus celle qui est gardée : `withBenValue` en retire la marque.)
  const fields = d.fields.map((x) => (x === f ? { ...withBenValue(x, value, at), reviewedAt: at } : x));
  return withReport(sanitizeDossier({ ...d, fields }), key, at, (r) => ({ ...r, write: undefined, writeReason: undefined, correctedIn: where }));
}

/** Ligne de `copilot_field_outcome` : des clés, des natures et des booléens — jamais une valeur. */
export interface OutcomeRow {
  run_id: string;
  field_key: string;
  provider: Provider | null;
  widget: Widget | null;
  qtype: string;
  class: FieldClass;
  source: "profile" | "memory" | "alias" | "rule" | "llm" | "page" | "none";
  confidence: "high" | "medium" | "low" | null;
  required: boolean;
  written: boolean;
  verified: boolean | null;
  final_same: boolean | null;
  final_empty: boolean | null;
  reviewed: boolean | null;
  corrected_in: "panel" | "page" | null;
}

/** D'où le copilote tenait la réponse, pour la mesure. Une valeur de la personne n'a pas de source à lui. */
function outcomeSource(f: DossierField): OutcomeRow["source"] {
  if (f.edited) return "none";
  const [head, ...rest] = f.source.split(":");
  const tail = rest.join(":");
  if (head === "profile") return tail === "education.degree_timeline" ? "rule" : "profile";
  // La banque de réponses fait partie du profil candidat ; « (aucun bloc) » : rien n'en est sorti.
  if (head === "answers") return tail === COMPOSED ? "llm" : tail && !tail.startsWith("(") ? "profile" : "none";
  if (head === "retained") return "memory"; // sa réponse retenue : une mémoire, pour la mesure
  return head === "memory" || head === "alias" || head === "llm" || head === "page" ? head : "none";
}

/**
 * Lignes de mesure d'un remplissage envoyé : une par champ rapporté par l'extension et connu du
 * dossier (hors cachés), la première si un champ revient deux fois. « Relu » : vrai dès que la
 * personne a validé, corrigé ou saisi elle-même la valeur ; sans objet pour un autre champ sûr.
 */
export function outcomeRows(run: { id: string; provider: Provider | null }, d: Dossier, outcomes: FieldOutcome[]): OutcomeRow[] {
  const provider = run.provider ?? (isOneOf(PROVIDERS, d.job.provider) ? d.job.provider : null);
  const seen = new Set<string>();
  const rows: OutcomeRow[] = [];
  for (const o of outcomes) {
    const f = d.fields.find((x) => x.key === o.key);
    if (!f || f.kind === "hidden" || seen.has(f.key) || f.key.length > 200) continue;
    seen.add(f.key);
    rows.push({
      run_id: run.id,
      field_key: f.key,
      provider,
      widget: isOneOf(WIDGETS, f.widget) ? f.widget : null,
      qtype: f.type,
      class: fieldClass(f),
      source: outcomeSource(f),
      confidence: isOneOf(["high", "medium", "low"] as const, f.confidence) ? f.confidence : null,
      required: f.required,
      written: o.written,
      verified: o.verified,
      final_same: o.finalSame,
      final_empty: o.finalEmpty,
      reviewed: f.reviewedAt || f.edited ? true : fieldState(d, f) === "sure" ? null : false,
      corrected_in: o.correctedIn ?? d.runner?.fields?.[f.key]?.correctedIn ?? null,
    });
  }
  return rows;
}

export const RUN_STATES: readonly RunState[] = [
  "queued", "opening", "reading", "resolving", "filling", "review", "unconfirmed", "submitted", "blocked", "interrupted", "abandoned",
];
export const BLOCKED_REASONS: readonly BlockedReason[] = ["login_required", "posting_closed", "no_form", "needs_permission", "unsupported", "error"];
export const WRITE_STATUSES: readonly WriteStatus[] = ["ok", "failed", "skipped"];
export const WRITE_REASONS: readonly WriteReason[] = [
  "not_found", "hidden", "no_option", "ambiguous", "no_driver", "no_mark", "occupied", "forbidden", "verify_failed", "no_file", "error",
];

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * Corps de `PATCH /runs/:id` → `RunPatch`, ou null s'il n'en a pas la forme. Les états
 * `submitted` (route dédiée) et `queued` (posé par la base à la création) ne se demandent pas.
 * Une raison d'écriture est un code de la liste, jamais un texte libre : une raison inconnue est
 * jetée (l'écriture, elle, est gardée) — rien ne passe en douce, et une extension en avance sur
 * le contrat ne perd pas pour autant son changement d'état.
 */
export function parseRunPatch(raw: unknown): RunPatch | null {
  const b = record(raw);
  if (!b) return null;
  const patch: RunPatch = {};
  if (b.state !== undefined) {
    if (!isOneOf(RUN_STATES, b.state) || b.state === "submitted" || b.state === "queued") return null;
    patch.state = b.state;
  }
  if (b.blockedReason !== undefined) {
    if (b.blockedReason !== null && !isOneOf(BLOCKED_REASONS, b.blockedReason)) return null;
    patch.blockedReason = b.blockedReason;
  }
  if (b.provider !== undefined) {
    if (!isOneOf(PROVIDERS, b.provider)) return null;
    patch.provider = b.provider;
  }
  if (b.formUrl !== undefined) {
    if (typeof b.formUrl !== "string" || !/^https:\/\//.test(b.formUrl) || b.formUrl.length > 2048) return null;
    patch.formUrl = b.formUrl;
  }
  if (b.stepIndex !== undefined) {
    if (!wholeIn(b.stepIndex, 0, 1000)) return null;
    patch.stepIndex = b.stepIndex;
  }
  if (b.stepCount !== undefined) {
    if (b.stepCount !== null && !wholeIn(b.stepCount, 1, 30)) return null;
    patch.stepCount = b.stepCount;
  }
  if (b.writes !== undefined) {
    const writes = record(b.writes);
    if (!writes || Object.keys(writes).length > MAX_SURVEY_QUESTIONS) return null;
    patch.writes = {};
    for (const [key, value] of Object.entries(writes)) {
      const w = record(value);
      if (!w || !isOneOf(WRITE_STATUSES, w.write)) return null;
      patch.writes[key] = {
        write: w.write,
        ...(isOneOf(WRITE_REASONS, w.reason) ? { reason: w.reason } : {}),
        ...(typeof w.chosen === "string" && w.chosen !== "" && w.chosen.length <= 500 ? { chosen: w.chosen } : {}),
      };
    }
  }
  return patch;
}

/** Champs rapportés par envoi au-delà desquels le compte rendu est refusé. */
export const MAX_OUTCOMES = 500;
/** Longueur gardée du texte de la confirmation (la note de l'étape « envoyée »). */
export const MAX_CONFIRMATION_CHARS = 300;

/**
 * Corps de `POST /runs/:id/submitted` → `SubmittedBody`, ou null s'il n'en a pas la forme. Seuls
 * les booléens du contrat sont gardés : une valeur glissée dans un sort de champ est jetée.
 */
export function parseSubmittedBody(raw: unknown): SubmittedBody | null {
  const b = record(raw);
  if (!b || !Array.isArray(b.outcomes) || b.outcomes.length > MAX_OUTCOMES) return null;
  const flag = (v: unknown): v is boolean | null | undefined => v === undefined || v === null || typeof v === "boolean";
  const outcomes: FieldOutcome[] = [];
  for (const item of b.outcomes) {
    const o = record(item);
    if (!o || typeof o.key !== "string" || o.key === "" || typeof o.written !== "boolean") return null;
    if (!flag(o.verified) || !flag(o.finalSame) || !flag(o.finalEmpty)) return null;
    if (o.correctedIn !== undefined && o.correctedIn !== null && o.correctedIn !== "panel" && o.correctedIn !== "page") return null;
    outcomes.push({
      key: o.key,
      written: o.written,
      verified: o.verified ?? null,
      finalSame: o.finalSame ?? null,
      finalEmpty: o.finalEmpty ?? null,
      correctedIn: o.correctedIn ?? null,
    });
  }
  if (b.confirmation === undefined || b.confirmation === null) return { outcomes, confirmation: null };
  const c = record(b.confirmation);
  if (!c || typeof c.url !== "string" || typeof c.text !== "string") return null;
  return {
    outcomes,
    confirmation: { url: c.url.slice(0, 2048), text: c.text.replace(/\s+/g, " ").trim().slice(0, MAX_CONFIRMATION_CHARS) },
  };
}
