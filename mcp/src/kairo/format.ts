import type { OpportunityRow } from "./columns.js";
import { KIND_LABELS, type KindValue } from "./labels.js";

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

/** Une ligne de texte humain pour une offre (listes) — jamais l'id brut. */
export function summaryLine(o: OpportunitySummary, extra?: string): string {
  const score = o.score === null ? "—" : String(o.score);
  const lieu = o.teletravail ? `${o.lieu} (télétravail)` : o.lieu;
  const echeance = o.echeance ? ` · échéance ${o.echeance}` : "";
  return `[${score}] ${o.entreprise} — ${o.titre} (${o.type}, ${lieu})${echeance}${extra ? ` · ${extra}` : ""}`;
}
