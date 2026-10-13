/**
 * « Candidater » côté client : empreinte du dossier (même algorithme que
 * scraper/apply/planner.py `dossier_hash`, revérifiée par apply_runner.py avant
 * tout envoi), état RÉEL du dossier et statut humain de chaque champ.
 *
 * Questions sensibles (décision de Ben, 01/10/2026 — remplace « sensibles jamais en
 * base ») : à une question FERMÉE (Oui / Non, liste : visa, autorisation de travail,
 * sponsoring, EEO), Ben répond dans la fiche comme aux autres champs ; la réponse vit dans
 * le dossier de SA candidature (RLS propriétaire) et n'est affichée nulle part ailleurs.
 * Le profil local n'en est que le défaut pré-rempli. Une question OUVERTE reste hors de
 * l'app : on sait seulement si le profil local y répond.
 */
import type { Venue } from "./user";
import type { Application, Dossier, DossierField, Opportunity, RunnerFieldReport } from "./types";

/** Une offre Greenhouse (seul ATS de la phase 1). */
export function isGreenhouse(opp: Pick<Opportunity, "source" | "url">): boolean {
  return opp.source.startsWith("ats:greenhouse:") || /greenhouse\.io/i.test(opp.url);
}

/** sha256 des paires (clé, valeur) triées, hors champs sensibles et cachés — 24 hex. */
export async function dossierHash(d: Dossier): Promise<string> {
  const pairs = d.fields
    .filter((f) => f.kind !== "sensitive" && f.kind !== "hidden")
    .map((f): [string, DossierField["value"]] => [f.key, f.value])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // json.dumps(separators=(",", ":"), ensure_ascii=False) ≡ JSON.stringify compact.
  const raw = JSON.stringify(pairs);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

/** Champs réellement visibles dans la relecture (les cachés ne disent rien à Ben). */
export function reviewFields(d: Dossier): DossierField[] {
  return d.fields.filter((f) => f.kind !== "hidden");
}

export const SELECT_TYPES = new Set(["multi_value_single_select", "multi_value_multi_select"]);

export function isEmptyValue(v: DossierField["value"] | undefined | null): boolean {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

/** Question sensible FERMÉE (Oui / Non, liste) : Ben y répond dans la fiche (miroir de planner.is_closed_sensitive). */
export function isClosedSensitive(f: DossierField): boolean {
  return f.kind === "sensitive" && SELECT_TYPES.has(f.type) && (f.options?.length ?? 0) > 0;
}

/**
 * Réponse d'une question sensible fermée, dans la forme de SA question : une option (liste à un
 * choix) ou les options choisies (liste à choix multiple) — des options du formulaire seulement ;
 * sinon vide (un dossier d'avant la décision portait une note à la place : jamais affichée comme
 * une réponse). Le profil donne UNE réponse, écrite comme un texte : sur une question à choix
 * multiple, elle se lit comme une liste d'un élément.
 */
export function sensitiveValue(f: DossierField): string | string[] {
  const options = f.options ?? [];
  const given = (Array.isArray(f.value) ? f.value : typeof f.value === "string" && f.value !== "" ? [f.value] : []).filter((v) => options.includes(v));
  if (f.type === "multi_value_multi_select") return [...new Set(given)];
  return given.length === 1 ? given[0] : "";
}

/** La même, en un texte (la fiche montre UNE réponse ; plusieurs options choisies s'y lisent à la suite). */
export function sensitiveAnswer(f: DossierField): string {
  const value = sensitiveValue(f);
  return Array.isArray(value) ? value.join(", ") : value;
}

/**
 * Garde-fou à l'écriture, rejoué côté serveur (`fromDossier`) : la réponse que BEN donne à une
 * question sensible fermée est une option du formulaire (plusieurs si la question en accepte
 * plusieurs), ou rien — jamais un texte arbitraire.
 */
export function sanitizeDossier(d: Dossier): Dossier {
  return {
    ...d,
    fields: d.fields.map((f) => {
      if (!isClosedSensitive(f) || !f.edited) return f;
      const value = sensitiveValue(f);
      return JSON.stringify(value) === JSON.stringify(f.value) ? f : { ...f, value, answered: !isEmptyValue(value) };
    }),
  };
}

/** Rapport de l'exécuteur pour ce champ, s'il vaut encore : la valeur essayée n'a pas changé. */
export function runnerEntry(d: Dossier, f: DossierField): RunnerFieldReport | null {
  const e = d.runner?.fields?.[f.key];
  if (!e) return null;
  if (e.value !== undefined && JSON.stringify(e.value) !== JSON.stringify(f.value)) return null;
  return e;
}

/** Le dernier essai à blanc est-il antérieur à cet instant (préparation du dossier, saisie de Ben) ? */
function runnerOlderThan(d: Dossier, iso: string): boolean {
  const ran = Date.parse(d.runner?.at ?? ""), then = Date.parse(iso);
  return Number.isFinite(ran) && Number.isFinite(then) && ran < then;
}

/** Options proposées à Ben : celles relevées sur la page (liste « maison »), sinon celles de l'API. */
export function fieldOptions(d: Dossier, f: DossierField): string[] {
  const fromPage = d.runner?.fields?.[f.key]?.options;
  if (fromPage && fromPage.length) return fromPage;
  return f.options ?? [];
}

/** Problème BLOQUANT d'un champ : à régler avant l'envoi. */
export type FieldIssue =
  | "required_empty"
  | "attestation"
  | "no_option"
  | "not_found"
  | "error"
  | "mismatch"
  | "sensitive_missing";

/** Statut d'un champ à régler, en clair. Une question sensible fermée se règle ici, par Ben. */
export function issueLabel(v: FieldView, venue: Venue = "local"): string {
  if (!v.issue) return "";
  if (v.issue === "sensitive_missing" && v.editable) return "À répondre toi-même";
  if (v.issue === "sensitive_missing" && venue === "cloud") return "Pas de réponse dans ton profil candidat (Réglages)";
  return ISSUE_LABELS[v.issue];
}

export const ISSUE_LABELS: Record<FieldIssue, string> = {
  required_empty: "À compléter",
  attestation: "À cocher toi-même",
  no_option: "Pas dans la liste du formulaire : choisis",
  not_found: "Introuvable sur la page du formulaire",
  error: "Le remplissage a échoué à l'essai",
  mismatch: "Saisi autrement sur la page : vérifie",
  sensitive_missing: "Pas de réponse dans ton profil local (apply/profile.yaml)",
};

export interface FieldView {
  f: DossierField;
  issue: FieldIssue | null;
  /** Information non bloquante, en clair (« À vérifier », « modifié par toi »…). */
  note: string | null;
  options: string[];
  /** Éditable en place : ni fichier, ni caché, ni question sensible ouverte. */
  editable: boolean;
  /** Facultatif, vide, sans problème : replié en bas. */
  quiet: boolean;
}

export function fieldView(d: Dossier, f: DossierField, venue: Venue = "local"): FieldView {
  // Champ sensible : du rapport d'essai, seul le statut compte (défense en profondeur :
  // l'exécuteur n'écrit rien d'autre, mais une option retenue ne s'affiche jamais ici).
  const raw = runnerEntry(d, f);
  const r = raw && f.kind === "sensitive" ? { status: raw.status } : raw;
  const closed = isClosedSensitive(f);
  const empty = closed ? isEmptyValue(sensitiveValue(f)) : isEmptyValue(f.value);
  const options = fieldOptions(d, f);
  const editable = closed || (f.kind !== "sensitive" && f.kind !== "file" && f.kind !== "hidden" && f.kind !== "attestation");
  let issue: FieldIssue | null = null;
  if (f.kind === "attestation") {
    if (f.required && f.value !== true) issue = "attestation";
  } else if (closed) {
    // La réponse est dans le dossier. Le rapport d'essai n'en garde pas la valeur : son constat
    // ne vaut que s'il est postérieur à la réponse (saisie de Ben, sinon préparation).
    const fresh = r && !runnerOlderThan(d, f.editedAt ?? d.generatedAt) ? r : null;
    if (empty) issue = "sensitive_missing";
    else if (fresh?.status === "no_option") issue = "no_option";
    else if (fresh?.status === "error") issue = "error";
  } else if (f.kind === "sensitive") {
    // Le dernier essai est reporté tel quel dans un dossier re-préparé. S'il date d'AVANT la
    // préparation et que la réponse est désormais dans le profil local, son constat est périmé.
    const stale = f.answered === true && runnerOlderThan(d, d.generatedAt);
    // « Sans objet » (drapeau optionnel du planificateur : « type de sponsoring » pour un pays
    // où aucun n'est demandé) : rien à régler, rien ne sera saisi.
    const moot = f.flag === "optionnel" && !f.required;
    if (!moot && (f.answered === false || (r?.status === "sensitive_missing" && !stale))) issue = "sensitive_missing";
  } else if ((f.required || r?.status === "required_empty") && empty) {
    // Requis d'après le dossier, ou d'après la PAGE (relevé du dernier essai à blanc).
    issue = "required_empty";
  } else if (r?.status === "no_option") {
    issue = "no_option";
  } else if (r?.status === "not_found" && f.required) {
    issue = "not_found";
  } else if (r?.status === "error") {
    issue = "error";
  } else if (r?.status === "mismatch") {
    issue = "mismatch";
  }
  let note: string | null = null;
  if (!issue) {
    if (f.edited) note = "modifié par toi";
    else if (closed) note = venue === "cloud" ? "Pré-rempli depuis ton profil candidat" : "Pré-rempli depuis ton profil local";
    else if (r?.status === "filled" && r.chosen) note = `Sur le formulaire : «\u00a0${r.chosen}\u00a0»`;
    else if (r?.status === "not_found" && !empty) note = "Absent du formulaire en ligne";
    else if (f.kind === "free_text" && !empty && f.flag === "a_valider") note = "Brouillon à relire";
    else if (!empty && f.confidence === "low") note = "À vérifier";
  }
  const unanswered = f.kind === "sensitive" ? !closed && f.answered === false && f.flag === "optionnel" : empty;
  const quiet = !issue && unanswered && !f.required && f.kind !== "attestation";
  return { f, issue, note, options, editable, quiet };
}

export interface EligibilityNotice {
  level: "hors_cible" | "a_risque" | "info";
  title: string;
  reasons: string[];
}

/**
 * Avertissement d'éligibilité à montrer en tête du dossier : verdict (hors cible, à risque) et
 * raisons — celles du rapport d'exigences, et celles que le FORMULAIRE dit lui-même (« offre
 * réservée master / doctorat »). Rien à dire : null.
 */
export function eligibilityNotice(d: Dossier): EligibilityNotice | null {
  const { verdict, reasons, forced } = d.eligibility;
  const level = verdict === "hors_cible" ? "hors_cible" : verdict === "a_risque" ? "a_risque" : "info";
  if (level === "info" && reasons.length === 0) return null;
  const title =
    level === "hors_cible" ? (forced ? "Hors cible — dossier préparé quand même" : "Hors cible") : level === "a_risque" ? "À risque" : "À savoir";
  // Le rapport d'exigences préfixe ses raisons négociables par « à risque : » : le titre le dit déjà.
  const clean = (r: string) => (level === "a_risque" ? r.replace(/^à risque\s*:\s*/i, "") : r);
  return { level, title, reasons: reasons.map((r) => clean(r)).map((r) => r.charAt(0).toUpperCase() + r.slice(1)) };
}

/**
 * Un champ à régler que Ben ne peut PAS corriger dans l'app : sa réponse vit sur son Mac
 * (question sensible ouverte, document). L'app ne peut que le lui montrer.
 */
export function isLocalIssue(v: FieldView): boolean {
  return v.issue !== null && !v.editable && v.f.kind !== "attestation";
}

/**
 * Où et comment régler un champ « local », en une phrase. Pour une réponse sensible, le statut
 * juste au-dessus nomme déjà le fichier (ISSUE_LABELS.sensitive_missing) : on ne le répète pas.
 */
export function localHelp(f: DossierField, venue: Venue = "local"): string {
  if (venue === "cloud") {
    return f.kind === "file" || f.type === "input_file"
      ? "Dépose ton CV dans Réglages, sous Profil candidat, puis prépare à nouveau le dossier."
      : "Cette réponse vient de ton profil candidat : complète-la dans Réglages, puis prépare à nouveau le dossier.";
  }
  return f.kind === "file"
    ? "Ce document reste sur ton Mac : donne-le à Claude, ou indique-le dans apply/profile.yaml."
    : "Cette réponse reste sur ton Mac : donne-la à Claude, ou écris-la toi-même dans ce fichier.";
}

export interface DossierTarget {
  key: string;
  /** edit = l'éditeur du champ s'ouvre ; local = le champ est montré avec son explication. */
  mode: "edit" | "local";
}

/**
 * Où mène l'action principale de la fiche : le premier champ que Ben peut corriger ici,
 * sinon le premier qui se règle sur son Mac, sinon rien (plus rien à régler).
 */
export function dossierTarget(summary: Pick<DossierSummary, "issues">): DossierTarget | null {
  const here = summary.issues.find((v) => !isLocalIssue(v));
  if (here) return { key: here.f.key, mode: "edit" };
  const local = summary.issues[0];
  return local ? { key: local.f.key, mode: "local" } : null;
}

/** Sections de la relecture (choix de Ben, labo épure : réponses groupées sous 4 intertitres). */
export type DossierSection = "identity" | "studies" | "documents" | "questions";

export const SECTION_ORDER: DossierSection[] = ["identity", "studies", "documents", "questions"];

export const SECTION_LABELS: Record<DossierSection, string> = {
  identity: "Identité",
  studies: "Études",
  documents: "Documents",
  questions: "Questions",
};

// Sans source de profil, seul le libellé du formulaire (anglais, Greenhouse) renseigne.
const RX_STUDIES = /college|university|school|major|(field|area) of study|degree|education|graduat|student|gpa|languages?|full[- ]?time employment/i;
const RX_IDENTITY = /\bname\b|e-?mail|phone|linkedin|github|website|portfolio|pronoun/i;

/**
 * Section d'un champ : d'abord d'où vient sa réponse dans le profil (stable d'un
 * formulaire à l'autre), sinon son libellé ; tout le reste est une question de l'employeur.
 */
export function fieldSection(f: DossierField): DossierSection {
  if (f.kind === "file" || f.type === "input_file" || f.source.startsWith("profile:documents.")) return "documents";
  if (/^profile:(identity|links)\./.test(f.source)) return "identity";
  if (/^profile:(education\.|skills\.|spoken_languages)/.test(f.source)) return "studies";
  if (f.source.startsWith("profile:") && f.kind !== "sensitive") return "questions";
  if (RX_STUDIES.test(f.label)) return "studies";
  if (RX_IDENTITY.test(f.label)) return "identity";
  return "questions";
}

/** Réponses rangées par section, dans l'ordre d'affichage ; les sections vides sont omises. */
export function groupBySection(views: FieldView[]): { section: DossierSection; views: FieldView[] }[] {
  return SECTION_ORDER.map((section) => ({ section, views: views.filter((v) => fieldSection(v.f) === section) })).filter(
    (g) => g.views.length > 0,
  );
}

export type DossierState =
  | "preparing"
  | "to_complete"
  | "to_validate"
  | "validated"
  | "ready_to_send"
  | "to_fix"
  | "sending"
  | "sent";

export const DOSSIER_STATE_LABELS: Record<DossierState, string> = {
  preparing: "En préparation",
  to_complete: "À compléter",
  to_validate: "À valider",
  validated: "Validé",
  ready_to_send: "Prêt à envoyer",
  to_fix: "À corriger",
  sending: "Envoi en cours",
  sent: "Envoyée",
};

export interface DossierSummary {
  state: DossierState;
  label: string;
  /** Une ligne, en clair : ce qu'il reste à faire. */
  line: string;
  views: FieldView[];
  issues: FieldView[];
  /** Validation possible : rien de requis ne manque (le reste se règle à l'essai). */
  canValidate: boolean;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/** État RÉEL du dossier : un dossier validé dont l'essai a échoué est « À corriger ». */
export function dossierSummary(
  app: Pick<Application, "applyStatus" | "dossier" | "applyError" | "approvedAt">,
  venue: Venue = "local",
): DossierSummary | null {
  const status = app.applyStatus;
  if (!status) return null;
  const d = app.dossier;
  const views = d ? reviewFields(d).map((f) => fieldView(d, f, venue)) : [];
  const cloud = venue === "cloud";
  const issues = views.filter((v) => v.issue);
  // Valider = dire « c'est ce que j'envoie » : pas tant qu'une question à laquelle Ben répond ici est vide.
  const missingRequired = issues.some(
    (v) => v.issue === "required_empty" || v.issue === "attestation" || (v.issue === "sensitive_missing" && v.editable),
  );
  const n = issues.length;
  const toSettle = n ? `${plural(n, "champ", "champs")} à régler avant l'envoi` : "";
  const mk = (state: DossierState, line: string): DossierSummary => ({
    state, label: DOSSIER_STATE_LABELS[state], line, views, issues, canValidate: d !== null && !missingRequired,
  });
  if (status === "queued" || !d) return mk("preparing", `Kairo prépare le dossier depuis ton profil ${cloud ? "candidat" : "local"}.`);
  if (status === "submitted") return mk("sent", "Candidature envoyée.");
  if (status === "submitting") return mk("sending", cloud ? "Envoi en cours." : "Envoi en cours depuis ton Mac.");
  if (n || status === "needs_human" || status === "failed") {
    const line = toSettle || app.applyError || "L'envoi s'est arrêté : à reprendre.";
    return mk(status === "approved" || status === "needs_human" || status === "failed" ? "to_fix" : "to_complete", line);
  }
  if (status === "drafted" || status === "ready") return mk("to_validate", "Relis les réponses, puis valide.");
  // approved, sans problème connu
  const ran = d.runner && (!app.approvedAt || d.runner.at >= app.approvedAt);
  if (ran && d.runner?.ok) return mk("ready_to_send", "Essai à blanc réussi : rien n'est parti.");
  if (cloud) return mk("validated", "Validé. Lance un essai à blanc : Kairo remplit le formulaire sans rien envoyer.");
  return mk("validated", "Validé. L'essai à blanc tourne sur ton Mac : demande-le à Claude, ou colle la commande dans le Terminal. Rien n'est envoyé.");
}

/** Statut de préparation après une modification (miroir de planner.status_for). */
export function statusFor(d: Dossier): "drafted" | "ready" {
  const missing = d.fields.some((f) =>
    isClosedSensitive(f)
      ? f.required && isEmptyValue(sensitiveValue(f))
      : f.required && ["unknown", "free_text", "known", "choice"].includes(f.kind) && isEmptyValue(f.value),
  );
  return missing ? "drafted" : "ready";
}

/** Nouvelle version d'un champ modifié par Ben (valeur marquée comme la sienne, et datée). */
export function withBenValue(f: DossierField, value: DossierField["value"], at: string = new Date().toISOString()): DossierField {
  if (f.kind === "attestation") return { ...f, value, edited: true, editedAt: at };
  // Une réponse sensible reste sensible : hors de l'empreinte, hors des rapports d'essai.
  if (f.kind === "sensitive") return { ...f, value, edited: true, editedAt: at, answered: !isEmptyValue(value) };
  const kind: DossierField["kind"] = SELECT_TYPES.has(f.type) ? "choice" : f.kind === "unknown" ? "known" : f.kind;
  // Une réponse retenue par le copilote (`retained_at`) puis changée n'est plus celle qui est
  // gardée : la marque tombe, d'où que vienne la correction (fiche, panneau, page).
  const extras = f.extras && "retained_at" in f.extras ? Object.fromEntries(Object.entries(f.extras).filter(([k]) => k !== "retained_at")) : f.extras;
  return { ...f, value, kind: isEmptyValue(value) && f.kind === "unknown" ? "unknown" : kind, flag: null, edited: true, editedAt: at, ...(extras === f.extras ? {} : { extras }) };
}

/** Texte d'une valeur (listes jointes, fichier par son nom). */
export function valueText(f: DossierField): string {
  if (Array.isArray(f.value)) return f.value.join(", ");
  if (typeof f.value === "boolean") return f.value ? "cochée" : "non cochée";
  if (f.kind === "file") return f.filename ?? String(f.value).split("/").pop() ?? "";
  return String(f.value ?? "");
}
