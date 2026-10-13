/**
 * Le plafond de candidatures d'un employeur (« you may submit a maximum of 2 applications ») —
 * module pur, UNE règle pour la file « À envoyer » (`send-queue.ts`, qui le dit avant de
 * partir) et pour le serveur du copilote (`copilot-server.ts`, qui le tient).
 *
 * Le plafond est un fait d'une annonce, lu avec sa citation (`opportunity.apply_limit`,
 * migration 111, `scraper/apply_limits.py`) ; il vaut pour l'EMPLOYEUR : toutes ses annonces
 * suivies par le compte, qu'elles portent la phrase ou non. Les employeurs se rapprochent par
 * leur nom exact, casse et espaces près — jamais par ressemblance (règle du projet).
 */
import { POST_SEND_STEPS, type Step } from "./timeline";

/** Une candidature partie chez l'employeur — refusée ou sans réponse, elle a compté. */
export const SENT_STEPS: readonly Step[] = ["sent", ...POST_SEND_STEPS];

export function isSentStep(step: unknown): boolean {
  return typeof step === "string" && (SENT_STEPS as readonly string[]).includes(step);
}

/** Le même employeur, écrit comme ses annonces l'écrivent. */
export function employerKey(company: unknown): string {
  return typeof company === "string" ? company.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

/** Une offre suivie par le compte, vue du plafond : son employeur, ce que son annonce énonce, et si la candidature est partie. */
export interface TrackedOffer {
  company: string | null | undefined;
  applyLimit?: { max: number; quote: string } | null;
  sent: boolean;
}

export interface EmployerCap {
  /** Le nom à montrer (celui de l'annonce qui porte le plafond retenu). */
  company: string;
  max: number;
  /** La phrase de l'annonce, mot pour mot. */
  quote: string;
  /** Candidatures déjà parties chez cet employeur. */
  sent: number;
}

/**
 * Les employeurs plafonnés parmi les offres suivies : le plafond le plus strict lu dans une de
 * leurs annonces, et leurs candidatures déjà parties. Un plafond sans sa phrase n'en est pas un.
 */
export function employerCaps(tracked: TrackedOffer[]): Map<string, EmployerCap> {
  const caps = new Map<string, EmployerCap>();
  for (const offer of tracked) {
    const key = employerKey(offer.company);
    const cap = offer.applyLimit;
    if (!key || !cap || !Number.isInteger(cap.max) || cap.max < 1 || !cap.quote.trim()) continue;
    if (cap.max < (caps.get(key)?.max ?? Infinity)) caps.set(key, { company: String(offer.company).trim(), max: cap.max, quote: cap.quote.trim(), sent: 0 });
  }
  for (const offer of tracked) {
    const cap = offer.sent ? caps.get(employerKey(offer.company)) : undefined;
    if (cap) cap.sent += 1;
  }
  return caps;
}
