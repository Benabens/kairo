/**
 * Courrier (migrations 155-156, 176) — module PUR : le journal des messages de recruteurs lus
 * par Kairo, et ce qu'on en dit à l'écran. Glossaire : CONTEXT.md (message de recruteur, lecture,
 * citation, appliqué seul / à vérifier / noté, adresse de suivi, candidature trouvée).
 *
 * Ce que la base garde d'un message : domaine de l'expéditeur, objet, date, la citation vérifiée,
 * l'effet. Jamais le corps : rien ici ne le suppose.
 */
import { timeOf } from "./dashboard";
import { APPLICATION_STATUS_LABELS } from "./constants";
import { STEP_LABELS, fmtDay, isStep, type Step } from "./timeline";
import type { ApplicationStatus } from "./types";

export const READINGS = ["ack", "rejection", "assessment", "interview", "offer", "other"] as const;
export type MailReading = (typeof READINGS)[number];
export const FATES = ["applied", "pending", "noted", "dismissed", "undone"] as const;
export type MailFate = (typeof FATES)[number];
export const WHYS = ["ambiguous", "sender", "domain", "reading", "not_live", "not_sent", "stale", "offer", "no_title", "other_post", "limit", "incomplete"] as const;
export type MailWhy = (typeof WHYS)[number];

export interface MailRow {
  id: string;
  channel: "gmail" | "forward";
  receivedAt: string;
  senderDomain: string;
  subject: string | null;
  reading: MailReading;
  quote: string | null;
  /** La candidature (rattachement sûr), sinon null : la personne choisit parmi `candidates`. */
  applicationId: string | null;
  candidates: string[];
  step: Step | null;
  stepDay: string | null;
  stepAt: string | null;
  dueDay: string | null;
  dueAt: string | null;
  durationMin: number | null;
  platform: string | null;
  link: string | null;
  /** L'effet pose (ou propose) « en process » sur l'entreprise ; `processId` : c'est lui qui l'a posé. */
  inProcess: boolean;
  processId: string | null;
  fate: MailFate;
  decidedBy: "kairo" | "person" | null;
  why: MailWhy | null;
  eventId: string | null;
  /**
   * Candidature TROUVÉE (176) : un message qui ne se rattachait à aucune. L'employeur et
   * l'intitulé sont CITÉS mot pour mot (`foundTitle` null : l'e-mail ne l'écrit pas) ;
   * `createdApplication` : la candidature que ce message a créée (Annuler la retire).
   */
  foundCompany: string | null;
  foundTitle: string | null;
  createdApplication: string | null;
  /**
   * Réessai (200) : `tries` essais automatiques déjà faits ; `nextTryAt` le prochain — null : il
   * attend la personne (« À vérifier »). `titleGuess` : l'intitulé de la candidature trouvée est
   * celui du test ou l'objet de l'e-mail, à confirmer.
   */
  tries: number;
  nextTryAt: string | null;
  titleGuess: boolean;
}

/** Essais automatiques d'un e-mail en attente avant qu'il attende la personne (MIROIR de `mail_retry`, 200). */
export const MAX_TRIES = 5;

export interface MailSource {
  channel: "gmail" | "forward";
  seenAt: string | null;
  cursorAt: string | null;
  error: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;

export function parseMailRow(raw: unknown): MailRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const reading = oneOf(READINGS, r.reading);
  const fate = oneOf(FATES, r.fate);
  const channel = oneOf(["gmail", "forward"] as const, r.channel);
  const id = str(r.id);
  const receivedAt = str(r.received_at);
  if (!reading || !fate || !channel || !id || !receivedAt) return null;
  const link = str(r.link);
  const duration = typeof r.duration_min === "number" && Number.isFinite(r.duration_min) ? r.duration_min : null;
  return {
    id,
    channel,
    receivedAt,
    senderDomain: str(r.sender_domain) ?? "",
    subject: str(r.subject),
    reading,
    quote: str(r.quote),
    applicationId: str(r.application_id),
    candidates: Array.isArray(r.candidates) ? r.candidates.filter((c): c is string => typeof c === "string") : [],
    step: isStep(str(r.step)) ? (r.step as Step) : null,
    stepDay: str(r.step_day),
    stepAt: str(r.step_at),
    dueDay: str(r.due_day),
    dueAt: str(r.due_at),
    durationMin: duration,
    platform: str(r.platform),
    // Un lien n'est jamais rendu s'il n'est pas https (la base le refuse déjà ; on ne s'y fie pas).
    link: link && /^https:\/\/[^\s<>"]+$/.test(link) ? link : null,
    inProcess: r.in_process === true,
    processId: str(r.process_id),
    fate,
    decidedBy: oneOf(["kairo", "person"] as const, r.decided_by),
    why: oneOf(WHYS, r.why),
    eventId: str(r.event_id),
    foundCompany: str(r.found_company),
    foundTitle: str(r.found_title),
    createdApplication: str(r.created_application),
    tries: typeof r.tries === "number" && Number.isFinite(r.tries) ? r.tries : 0,
    nextTryAt: str(r.next_try_at),
    titleGuess: r.title_guess === true,
  };
}

export function parseMailRows(raw: unknown): MailRow[] {
  return Array.isArray(raw) ? raw.map(parseMailRow).filter((r): r is MailRow => r !== null) : [];
}

export function parseMailSource(raw: unknown): MailSource | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const channel = oneOf(["gmail", "forward"] as const, r.channel);
  if (!channel) return null;
  return { channel, seenAt: str(r.seen_at), cursorAt: str(r.cursor_at), error: str(r.error) };
}

/* ------------------------------------------------------------------ */
/* Ce qu'on en dit                                                     */
/* ------------------------------------------------------------------ */

export const READING_LABEL: Record<MailReading, string> = {
  ack: "Accusé de réception",
  rejection: "Refus",
  assessment: "Test en ligne",
  interview: "Entretien",
  offer: "Offre",
  other: "Rien à faire",
};

/** Le sort d'un message, en badge (capitales par le style). */
export const FATE_BADGE: Record<MailFate, string> = {
  applied: "Appliqué",
  pending: "À vérifier",
  noted: "Noté",
  dismissed: "Écarté",
  undone: "Annulé",
};

/** Les étapes qu'un message peut poser (contrôle des actions serveur) : celles de `STEPS_OF`. */
export const MAIL_STEPS: readonly Step[] = ["sent", "rejected", "oa", "phone_screen", "tech_interview", "final_round", "replied", "offer"];

/** La source d'une offre privée née d'un e-mail (176, `mail_found_create`). */
export const FOUND_SOURCE = "custom:email";

/** Le choix d'étape d'un entretien (« type à préciser » = l'étape « Réponse reçue »). */
export const STEP_CHOICE_LABEL: Partial<Record<Step, string>> = {
  phone_screen: STEP_LABELS.phone_screen,
  tech_interview: STEP_LABELS.tech_interview,
  final_round: STEP_LABELS.final_round,
  replied: "Type à préciser",
};

/** Les étapes qu'une lecture peut poser, la première par défaut : MIROIR de `mail_steps_of` (155). */
export const STEPS_OF: Record<MailReading, Step[]> = {
  ack: ["sent"],
  rejection: ["rejected"],
  assessment: ["oa"],
  interview: ["replied", "phone_screen", "tech_interview", "final_round"],
  offer: ["offer"],
  other: [],
};

export function stepChoices(reading: MailReading): Step[] {
  return STEPS_OF[reading];
}

function stepOf(row: MailRow): Step | null {
  return row.step ?? STEPS_OF[row.reading][0] ?? null;
}

/** L'effet, posé ou proposé, en une ligne — et « en process » quand il en fait partie. */
export function effectText(row: MailRow): string {
  const base = isFound(row) ? foundEffect(row) : stepEffect(row);
  if (!row.inProcess) return base;
  if (row.fate === "applied") return row.processId ? `${base} · en process posé` : base;
  return row.fate === "pending" ? `${base} · et en process` : base;
}

function stepEffect(row: MailRow): string {
  if (row.why === "incomplete") return "Candidature non terminée · remise en Repéré";
  const step = stepOf(row);
  switch (step) {
    case "rejected":
      return `Candidature passée en ${APPLICATION_STATUS_LABELS.rejected}`;
    case "sent":
      return "Candidature marquée envoyée";
    case "oa": {
      const parts = [row.platform ? `Test en ligne ${row.platform}` : "Test en ligne"];
      if (row.durationMin) parts.push(`${row.durationMin} min`);
      const due = row.dueAt ?? row.dueDay;
      if (due) parts.push(`à rendre avant le ${fmtDay(row.dueDay ?? due)}${row.dueAt && timeOf(row.dueAt) ? ` à ${timeOf(row.dueAt)}` : ""}`);
      return parts.join(" · ");
    }
    case "phone_screen":
    case "tech_interview":
    case "final_round": {
      const day = row.stepDay ?? row.stepAt;
      if (!day) return `${STEP_LABELS[step]} · date à fixer`;
      const time = row.stepAt ? timeOf(row.stepAt) : null;
      return `${STEP_LABELS[step]} le ${fmtDay(day)}${time ? ` à ${time}` : ""}`;
    }
    case "replied":
      return "Invitation à un entretien · type à préciser";
    case "offer":
      return "Offre ajoutée à la candidature";
    default:
      return "Rien à faire";
  }
}

/** Une candidature trouvée : « Ajoutée au Pipeline en Candidaté », « À ajouter · Test en ligne… ». */
function foundEffect(row: MailRow): string {
  // Rattachée par la personne à une carte qui existait : l'effet de la 155, tel quel.
  if (row.fate === "applied" && !row.createdApplication) return stepEffect(row);
  const step = stepOf(row);
  const what =
    step === "sent" || step === "rejected"
      ? `en ${APPLICATION_STATUS_LABELS[step === "sent" ? "applied" : "rejected"]}`
      : `· ${step === "offer" ? "Offre reçue" : stepEffect(row)}`;
  if (row.fate === "applied") return `Ajoutée au Pipeline ${what}${row.titleGuess ? " · intitulé à confirmer" : ""}`;
  return `${row.fate === "pending" ? "À ajouter" : "Pas ajoutée"} ${what}`;
}

/** Pourquoi Kairo attend la personne, et quoi regarder. */
export function whyText(row: MailRow, ctx: { company: string | null; statusLabel: string | null }): string | null {
  if (isFoundToAdd(row) && row.why === "domain") {
    return `Employeur non prouvé : rien ne montre que ${row.senderDomain} écrit pour ${row.foundCompany}. Vérifie avant d'ajouter.`;
  }
  switch (row.why) {
    case "ambiguous":
      return `Plusieurs candidatures possibles${ctx.company ? ` chez ${ctx.company}` : ""} : choisis laquelle.`;
    case "sender":
      return `Expéditeur non prouvé : vérifie que l'e-mail vient bien de ${row.senderDomain}.`;
    case "domain":
      return `Domaine inconnu${ctx.company ? ` pour ${ctx.company}` : ""} : vérifie que ${row.senderDomain} est bien le sien. Une fois appliqué, Kairo le reconnaîtra, pour les suivants comme pour ceux en attente.`;
    case "reading":
      return row.quote
        ? "Lecture incertaine : la phrase citée ne le dit pas clairement."
        : "Lecture incertaine : Kairo n'a pas retrouvé de phrase qui le dise.";
    case "not_live":
      return `La candidature est déjà en ${ctx.statusLabel ?? "fin de parcours"} : Kairo ne la change pas seul.`;
    case "not_sent":
      return "Kairo ne savait pas cette candidature envoyée.";
    case "stale":
      return "E-mail plus ancien que la dernière étape notée.";
    case "offer":
      return "Une offre se confirme toi-même.";
    case "no_title":
      return "L'e-mail n'écrit pas l'intitulé du poste : écris-le pour l'ajouter.";
    case "other_post":
      return `Un autre poste chez ${row.foundCompany ?? ctx.company ?? "cet employeur"} ? Rattache l'e-mail à ta candidature s'il en parle, sinon ajoute-le comme nouvelle candidature.`;
    case "limit":
      return "Tu as atteint la limite d'offres ajoutées à la main : supprimes-en une pour ajouter celle-ci.";
    default:
      return null;
  }
}

export function statusLabel(status: ApplicationStatus | null | undefined): string | null {
  return status ? APPLICATION_STATUS_LABELS[status] : null;
}

/** Une candidature trouvée dans les e-mails (176), ajoutée ou non. */
export const isFound = (row: MailRow): boolean => row.foundCompany !== null;

/** Une candidature trouvée qui n'est pas (ou plus) dans le Pipeline : elle s'ajoute d'un clic. */
export const isFoundToAdd = (row: MailRow): boolean =>
  isFound(row) &&
  row.applicationId === null &&
  // Des candidatures possibles : seulement « un autre poste » (l'ajouter en plus est un choix),
  // jamais une ambiguïté (la même candidature, plusieurs fois : on choisit).
  (row.candidates.length === 0 || row.why === "other_post") &&
  row.reading !== "other" &&
  (row.fate === "pending" || row.fate === "dismissed" || row.fate === "undone");

/** Une candidature créée sans intitulé écrit (200) : l'intitulé du test ou de l'objet, à confirmer ou corriger. */
export const canConfirmTitle = (row: MailRow): boolean => row.fate === "applied" && row.titleGuess && row.createdApplication !== null;

/** Kairo réessaie-t-il encore cet e-mail seul (200) ? Sinon, en attente, il attend la personne. */
export const isRetrying = (row: MailRow): boolean => row.fate === "pending" && row.nextTryAt !== null;

/** Le badge d'un e-mail : son sort, ou « Réessai » tant que Kairo le reprend seul (200). */
export function fateBadge(row: MailRow): string {
  return isRetrying(row) ? "Réessai" : FATE_BADGE[row.fate];
}

/** « Kairo réessaie : essai 2 sur 5, le prochain dans 6 h » ; « Kairo a réessayé 5 fois : à toi de voir ». */
export function retryText(row: MailRow, nowIso: string): string | null {
  if (row.fate !== "pending") return null;
  if (row.nextTryAt) {
    const next = row.tries + 1;
    return `Kairo réessaie seul : essai ${next} sur ${MAX_TRIES}, ${until(row.nextTryAt, nowIso)}. Tu peux trancher avant.`;
  }
  if (row.tries > 0) return `Kairo a réessayé ${row.tries} fois sans trancher : à toi de voir.`;
  return null;
}

function until(iso: string, nowIso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.parse(nowIso)) / 60_000);
  if (minutes <= 1) return "à la prochaine lecture";
  if (minutes < 60) return `dans ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `dans ${hours} h` : `dans ${Math.round(hours / 24)} j`;
}

export const canUndo = (row: MailRow): boolean => row.fate === "applied";
export const canDismiss = (row: MailRow): boolean => row.fate === "pending";
export const canAdd = isFoundToAdd;
/** « Ajouter » demande l'intitulé quand l'e-mail ne l'écrit pas. */
export const needsTitle = (row: MailRow): boolean => isFoundToAdd(row) && row.foundTitle === null;
/** Appliquer à une candidature qui existe : il en faut une (sûre ou parmi les possibles). */
export const canApply = (row: MailRow): boolean =>
  row.reading !== "other" &&
  (row.applicationId !== null || row.candidates.length > 0) &&
  (row.fate === "pending" || row.fate === "dismissed" || row.fate === "undone");

/** « Tout ajouter » : les candidatures trouvées à vérifier qui ont leur intitulé — une offre se confirme une par une (même règle que `mail_found_add_all`). */
export const addableInBulk = (row: MailRow): boolean =>
  isFoundToAdd(row) && row.fate === "pending" && row.candidates.length === 0 && row.foundTitle !== null && row.reading !== "offer";

/** Les candidatures trouvées : ajoutées au Pipeline, et à ajouter (dont combien en un clic). */
export function foundSummary(rows: MailRow[]): { added: number; toAdd: number; bulk: number } {
  return {
    added: rows.filter((r) => isFound(r) && r.fate === "applied").length,
    toAdd: rows.filter((r) => isFoundToAdd(r) && r.fate === "pending").length,
    bulk: rows.filter(addableInBulk).length,
  };
}

/** « 12 candidatures trouvées dans tes e-mails · 3 à ajouter » ; null tant qu'il n'y en a aucune. */
export function foundLine(rows: MailRow[]): string | null {
  const { added, toAdd } = foundSummary(rows);
  const total = added + toAdd;
  if (total === 0) return null;
  const head = `${total} candidature${total > 1 ? "s" : ""} trouvée${total > 1 ? "s" : ""} dans tes e-mails`;
  // « · 27 à ajouter » ne disait pas à quoi (retour de Ben du 02/11) : la phrase le dit.
  return toAdd > 0 ? `${head}, dont ${toAdd} pas encore dans ton Pipeline.` : `${head}, toutes dans ton Pipeline.`;
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

/** « À vérifier » : ce qui attend la personne ; « Kairo réessaie » : ce qu'il reprend encore seul (200). */
export type JournalTab = "pending" | "retrying" | "found" | "applied" | "all";

export function filterJournal(rows: MailRow[], tab: JournalTab): MailRow[] {
  if (tab === "pending") return rows.filter((r) => r.fate === "pending" && !isRetrying(r));
  if (tab === "retrying") return rows.filter(isRetrying);
  if (tab === "found") return rows.filter(isFound);
  if (tab === "applied") return rows.filter((r) => r.fate === "applied");
  return rows;
}

export function journalCounts(rows: MailRow[]): Record<JournalTab, number> {
  return {
    pending: rows.filter((r) => r.fate === "pending" && !isRetrying(r)).length,
    retrying: rows.filter(isRetrying).length,
    found: rows.filter(isFound).length,
    applied: rows.filter((r) => r.fate === "applied").length,
    all: rows.length,
  };
}

/** La marque d'une candidature trouvée dans les e-mails (carte du Pipeline, fiche) : le message qui l'a créée. */
export interface FoundMark {
  mailId: string;
  receivedAt: string;
  senderDomain: string;
}

/** Les marques du compte, par candidature : celles que la base dit créées par un message (176). */
export function parseFoundMarks(raw: unknown): Record<string, FoundMark> {
  const out: Record<string, FoundMark> = {};
  if (!Array.isArray(raw)) return out;
  for (const r of raw as Record<string, unknown>[]) {
    const app = str(r?.created_application);
    const id = str(r?.id);
    const at = str(r?.received_at);
    if (app && id && at) out[app] = { mailId: id, receivedAt: at, senderDomain: str(r.sender_domain) ?? "" };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* La boîte, l'adresse de suivi                                        */
/* ------------------------------------------------------------------ */

function ago(iso: string, nowIso: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `il y a ${hours} h`;
  return `il y a ${Math.round(hours / 24)} j`;
}

/** « Dernière lecture il y a 12 min » (et l'erreur de la dernière passe, en clair). */
export function sourceLine(source: MailSource | null, nowIso: string): string | null {
  if (!source?.seenAt) return null;
  const base = `Dernière lecture ${ago(source.seenAt, nowIso)}`;
  return source.error ? `${base} · ${source.error}` : base;
}

export function forwardAddress(token: string | null, domain: string | null): string | null {
  if (!token || !/^[a-z0-9]{32}$/.test(token) || !domain) return null;
  return `${token}@${domain}`;
}

/** Le code de confirmation de Gmail ne sert que quelques heures : montré 48 h au plus. */
export function confirmCodeShown(confirmAt: string | null, nowIso: string): boolean {
  return !!confirmAt && Date.parse(nowIso) - Date.parse(confirmAt) < 48 * 3_600_000;
}

/**
 * Le filtre à créer dans Gmail : les plateformes de recrutement les plus courantes (chacune est
 * reconnue par le worker, `scraper/mail/platforms.py` — témoin dans les tests). La personne y
 * ajoute les domaines de ses employeurs.
 */
export const FILTER_DOMAINS = [
  "greenhouse.io", "greenhouse-mail.io", "lever.co", "ashbyhq.com", "myworkday.com", "smartrecruiters.com",
  "workable.com", "teamtailor.com", "hackerrank.com", "codesignal.com", "codility.com", "hirevue.com",
] as const;

export function gmailFilter(): string {
  return `from:(${FILTER_DOMAINS.join(" OR ")})`;
}
