import type { OpportunityRow } from "./columns.js";
import { KIND_LABELS, type KindValue } from "./labels.js";
import { inline } from "./tiers.js";

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind as KindValue] ?? kind;
}

/** Résumé d'une offre, commun aux trois outils de liste (meilleures offres, échéances, recherche). */
export interface OpportunitySummary {
  id: string;
  titre: string;
  entreprise: string;
  lieu: string;
  teletravail: boolean;
  type: string;
  score: number | null;
  raison_score: string;
  echeance: string | null;
  lien: string;
}

export function summaryOf(row: OpportunityRow): OpportunitySummary {
  return {
    id: row.id,
    titre: row.title,
    entreprise: row.company,
    lieu: row.location,
    teletravail: row.remote,
    type: kindLabel(row.kind),
    score: row.score,
    raison_score: row.score_reason ?? "",
    echeance: row.deadline,
    lien: row.url ?? "",
  };
}

/** Jours calendaires entre deux dates AAAA-MM-JJ (la deadline est une DATE, sans heure). */
export function daysBetween(fromIso: string, toIso: string): number {
  const ms = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Une ligne pour une offre (listes), terminée par son id technique (pour le modèle, pas pour la personne). */
export function summaryLine(o: OpportunitySummary, extra?: string): string {
  const score = o.score === null ? "—" : String(o.score);
  const lieu = o.teletravail ? `${inline(o.lieu)} (télétravail)` : inline(o.lieu);
  const echeance = o.echeance ? ` · échéance ${weekday(o.echeance)} ${o.echeance}` : "";
  return `[${score}] ${inline(o.entreprise)} — ${inline(o.titre)} (${o.type}, ${lieu})${echeance}${extra ? ` · ${extra}` : ""}${idTag(o.id)}`;
}

const WEEKDAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/**
 * Jour de la semaine d'une date AAAA-MM-JJ : écrit par le code, pour que le modèle n'ait pas à le
 * calculer (évals du 26/10 : « vendredi » annoncé pour un samedi).
 */
export function weekday(iso: string): string {
  const t = Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(t) ? "" : (WEEKDAYS[new Date(t).getUTCDay()] ?? "");
}

/**
 * Identifiant technique en fin de ligne : le MODÈLE en a besoin pour enchaîner (`offre`,
 * `ajouter_wishlist`…) — sans lui il invente des ids (évals du 26/10). Les instructions du
 * serveur lui interdisent de le montrer à la personne.
 */
export function idTag(id: string): string {
  return ` · id ${id}`;
}
