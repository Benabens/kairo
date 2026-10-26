/**
 * Capture — qui lit la note, et ce que l'écran en apprend (logique pure, sans réseau).
 *
 * Ordre : notification LinkedIn courte → lecture sans IA ; sinon Gemini en direct
 * (`lib/reseau/llm.ts`, quand le compte y a droit) ; Gemini muet ou fermé → fiche
 * minimale TOUT DE SUITE et la note part en file (job `capture_extract`, migration
 * 115) : le worker du compte la lit, l'écran se complète (`captureJobView`, puis
 * `mergeDraft`). Vercel n'appelle jamais d'autre IA que Gemini (docs/LLM-ROUTING.md).
 *
 * Quel que soit le lecteur, sa réponse passe par `parseExtraction` (citations
 * vérifiées) puis `groundExtraction` (rien qui ne soit dans la note).
 */
import {
  draftFromExtraction,
  fallbackExtraction,
  groundExtraction,
  jsonFromText,
  parseExtraction,
  promptContext,
  systemPrompt,
  type CaptureDraft,
  type PromptContext,
} from "./capture";
import { logEvent } from "../log";
import { extractionFromNotice, parseJobChangeNotice } from "./job-change";
import type { Contact, Organization } from "./types";

/** Au-delà, ce n'est plus une notification collée. */
const NOTICE_MAX = 320;

export type CaptureSource = "llm" | "notice" | "fallback";

/**
 * Ce que l'écran dit quand la lecture tarde ou échoue. Une phrase dit ce qui se passe,
 * la suivante ce que la personne peut faire ; aucun délai promis.
 */
export const CAPTURE_COPY = {
  /** Gemini saturé, pendant l'essai des autres modèles. */
  slow: "L'IA est très demandée : j'essaie d'autres modèles. Ta note ne bouge pas.",
  /** La note est en file : fiche minimale à l'écran, déjà modifiable. */
  pending: "L'IA lit encore ta note : la fiche se complète toute seule dès qu'elle a fini. Tu peux déjà la remplir, rien de ce que tu tapes ne sera remplacé.",
  /** La lecture est arrivée ; la seconde phrase seulement si la personne avait tapé quelque chose. */
  completed: "Fiche complétée par l'IA.",
  completedKept: "Fiche complétée par l'IA. Ce que tu avais tapé n'a pas changé.",
  /** Personne n'a lu la note (délai, panne, plafond de dépense). */
  failed: "L'IA n'a pas pu lire ta note. Complète la fiche à la main, ou relance la lecture.",
  /** Quota du compte atteint ; `quotaUntil` quand le worker dit la date du renouvellement. */
  quota: "Tu as atteint ta limite de lectures par l'IA. Complète la fiche à la main.",
  quotaUntil: (day: string) => `Tu as atteint ta limite de lectures par l'IA. Complète la fiche à la main : elles reviennent le ${day}.`,
  /** Ni Gemini ni file. */
  manual: "L'IA n'est pas disponible pour l'instant : complète la fiche à la main.",
  /** Compte sans abonnement en cours (plus de plan gratuit) : rien à relancer. */
  subscription: "La lecture par l'IA est réservée aux abonnés : complète la fiche à la main.",
} as const;

export interface CaptureNetwork {
  contacts: Contact[];
  organizations: Organization[];
}

export interface ReadCaptureInput extends CaptureNetwork {
  note: string;
  todayIso: string;
  todayLabel: string;
  /** Gemini en direct ; null = pas pour ce compte, ou pas configuré. */
  gemini: ((system: string, note: string) => Promise<{ text: string; model: string }>) | null;
  /** Mise en file de la note (rend l'identifiant du job) ; null = pas de file. */
  enqueue: ((note: string, context: PromptContext) => Promise<string>) | null;
}

export interface CaptureReading {
  draft: CaptureDraft;
  source: CaptureSource;
  warning: string | null;
  /** La note est en file : l'écran suit ce job. */
  pending: { id: string } | null;
}

/** Réponse d'un modèle (déjà parsée) → brouillon, par les deux garde-fous. */
function draftFromAnswer(answer: unknown, note: string, net: CaptureNetwork, todayIso: string): CaptureDraft {
  const extraction = groundExtraction(parseExtraction(answer, note), note, net.contacts, net.organizations);
  return draftFromExtraction(extraction, note, net.contacts, net.organizations, todayIso);
}

export async function readCapture(input: ReadCaptureInput): Promise<CaptureReading> {
  const { note, contacts, organizations, todayIso } = input;
  const notice = note.length <= NOTICE_MAX ? parseJobChangeNotice(note) : null;
  if (notice) {
    const draft = draftFromExtraction(extractionFromNotice(notice, contacts), note, contacts, organizations, todayIso);
    return { draft, source: "notice", warning: null, pending: null };
  }
  const context = promptContext(contacts, input.todayLabel, todayIso);
  if (input.gemini) {
    try {
      const started = Date.now();
      const { text, model } = await input.gemini(systemPrompt(context), note);
      const answer = jsonFromText(text);
      if (answer === null) throw new Error("réponse sans JSON");
      logEvent("info", "capture.read", { model, ms: Date.now() - started });
      return { draft: draftFromAnswer(answer, note, input, todayIso), source: "llm", warning: null, pending: null };
    } catch (err) {
      // Le message vient de `captureCompletion` : modèle, statut, code — jamais la note.
      logEvent("error", "capture.gemini.failed", { why: err instanceof Error ? err.message : "inconnu" });
    }
  }
  const draft = draftFromExtraction(fallbackExtraction(note), note, contacts, organizations, todayIso);
  if (input.enqueue) {
    try {
      const id = await input.enqueue(note, context);
      logEvent("info", "capture.queued", { after_gemini: input.gemini !== null });
      return { draft, source: "fallback", warning: null, pending: { id } };
    } catch (err) {
      // Message de la RPC (`capture_job_enqueue`) ou de PostgREST : jamais le contenu envoyé.
      logEvent("error", "capture.queue.failed", { why: err instanceof Error ? err.message : "inconnu" });
    }
  }
  return { draft, source: "fallback", warning: CAPTURE_COPY.manual, pending: null };
}

/**
 * Pourquoi le worker n'a pas lu la note (`result.reason`, `scraper/llm_worker.py`) :
 * quota du compte, plafond de dépense, Capture coupée pour les comptes publics, note que
 * plus personne n'attendait, ou panne.
 */
export type CaptureRefusal = "quota" | "cap" | "closed" | "subscription" | "expired" | "error";

/** Ce que la route lit d'un job `capture_extract` (RLS : celui du compte). */
export interface CaptureJobRow {
  status: string;
  payload: { note?: unknown; today_iso?: unknown } | null;
  result: { extraction?: unknown; reason?: CaptureRefusal | (string & {}); retry_at?: unknown } | null;
}

export type CaptureJobView =
  | { state: "pending" }
  | { state: "done"; draft: CaptureDraft }
  /** `retry` : relancer la lecture peut aboutir (panne passagère), ou non (quota, plafond, IA coupée). */
  | { state: "failed"; message: string; retry: boolean };

const OPEN = new Set(["queued", "waiting", "running"]);
const PARIS_DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });

/** « 1er novembre » — le jour où le quota du compte se renouvelle, s'il est dit et lisible. */
function quotaMessage(retryAt: unknown): string {
  const at = typeof retryAt === "string" ? Date.parse(retryAt) : NaN;
  if (!Number.isFinite(at)) return CAPTURE_COPY.quota;
  return CAPTURE_COPY.quotaUntil(PARIS_DATE.format(new Date(at)).replace(/^1 /, "1er "));
}

/**
 * État d'un job pour l'écran qui l'attend. Fini : la fiche lue, par les mêmes
 * garde-fous que Gemini. Échoué : une raison que la personne comprend — le détail
 * technique (`last_error`) reste dans la file.
 */
export function captureJobView(job: CaptureJobRow | null, net: CaptureNetwork): CaptureJobView {
  const failed: CaptureJobView = { state: "failed", message: CAPTURE_COPY.failed, retry: true };
  if (!job) return failed;
  if (OPEN.has(job.status)) return { state: "pending" };
  if (job.status !== "done") {
    const reason = job.result?.reason;
    if (reason === "quota") return { state: "failed", message: quotaMessage(job.result?.retry_at), retry: false };
    if (reason === "cap" || reason === "closed") return { state: "failed", message: CAPTURE_COPY.manual, retry: false };
    if (reason === "subscription") return { state: "failed", message: CAPTURE_COPY.subscription, retry: false };
    return failed;
  }
  const note = typeof job.payload?.note === "string" ? job.payload.note : "";
  const today = typeof job.payload?.today_iso === "string" ? job.payload.today_iso : "";
  const answer = job.result?.extraction;
  if (!note || !today || !answer || typeof answer !== "object") return failed;
  return { state: "done", draft: draftFromAnswer(answer, note, net, today) };
}
