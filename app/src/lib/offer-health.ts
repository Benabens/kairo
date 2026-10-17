/**
 * Offre retirée par l'employeur (migration 125, test réel du 17/10) — module pur.
 *
 * L'expiration est un fait de l'annonce, posé la nuit par `scraper/offers_health.py` : la page
 * répond 404, redirige vers une page d'erreur, dit « Page not found », l'annonce n'est plus
 * dans la liste de son board, ou c'est une reprise LinkedIn / Indeed trop ancienne. L'offre
 * n'est jamais supprimée : elle sort de l'Inbox et de la file « À envoyer », la fiche dit
 * quand et pourquoi, le copilote ne la prépare plus.
 */
import { formatDateShort } from "./format";

export const EXPIRED_REASONS = [
  "absent_from_board",
  "api_gone",
  "http_gone",
  "error_redirect",
  "not_found_page",
  "copy_of_expired",
  "aggregator_age",
] as const;
export type ExpiredReason = (typeof EXPIRED_REASONS)[number];

export interface OfferExpiry {
  /** Quand Kairo a vu l'annonce retirée. */
  at: string;
  /** null : une raison que cette version de l'app ne connaît pas — l'offre reste retirée. */
  reason: ExpiredReason | null;
  /** Ce qui a été vu (« HTTP 404 »…), tel que la passe de nuit l'a écrit. */
  evidence: string | null;
}

/** Badge des listes (capitales réservées aux badges, par le style). */
export const EXPIRED_BADGE = "Retirée";

const WHY: Record<ExpiredReason, string> = {
  absent_from_board: "Elle n'est plus listée sur la page carrière de l'employeur.",
  api_gone: "La plateforme de recrutement ne la connaît plus.",
  http_gone: "Sa page n'existe plus.",
  error_redirect: "Sa page renvoie vers une page d'erreur.",
  not_found_page: "Sa page dit qu'elle n'existe plus.",
  copy_of_expired: "L'annonce de l'employeur dont elle est la copie a été retirée.",
  aggregator_age: "Reprise LinkedIn ou Indeed trop ancienne, sans annonce de l'employeur : présumée retirée.",
};

/** Une ligne de la base (`my_opportunity` / `opportunity`, colonnes de la 125) ; null : ouverte. */
export function parseExpiry(row: unknown): OfferExpiry | null {
  const r = (row ?? {}) as { expired_at?: unknown; expired_reason?: unknown; expired_evidence?: unknown };
  if (typeof r.expired_at !== "string" || !r.expired_at) return null;
  const reason = (EXPIRED_REASONS as readonly unknown[]).includes(r.expired_reason) ? (r.expired_reason as ExpiredReason) : null;
  const evidence = typeof r.expired_evidence === "string" && r.expired_evidence.trim() ? r.expired_evidence.trim() : null;
  return { at: r.expired_at, reason, evidence };
}

export function expiryHeadline(e: OfferExpiry): string {
  return `Annonce retirée le ${formatDateShort(e.at)}`;
}

export function expiryWhy(e: OfferExpiry): string {
  return e.reason ? WHY[e.reason] : "L'annonce ne répond plus.";
}

/** Le refus du copilote (409 `offer_expired`) : ce qui s'est passé, et que rien n'a été préparé. */
export function expiredRefusal(company: string, e: OfferExpiry): string {
  return `${company} · offre retirée : l'annonce n'est plus en ligne (vu le ${formatDateShort(e.at)}). Rien n'a été préparé.`;
}
