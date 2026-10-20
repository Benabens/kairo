/**
 * Lecture de l'éligibilité (`fit_verdict`, `fit_gaps`, `fit_checked_at` de `my_opportunity`) —
 * port de `app/src/lib/eligibility.ts` (pure, sans dépendance Next.js) : même lecture, jamais de
 * verdict inventé, purement informatif (une offre n'est jamais écartée pour visa, CLAUDE.md).
 */
import { ELIGIBILITY_LABELS } from "./labels.js";

export type FitLevel = "ok" | "a_risque" | "hors_cible";
export type FitStatus = "acquis" | "partiel" | "manquant";
const LEVELS: readonly string[] = ["ok", "a_risque", "hors_cible"];
const STATUSES: readonly string[] = ["acquis", "partiel", "manquant"];

export interface FitGap {
  exigence: string;
  statut: FitStatus;
  niveau: FitLevel;
  citation: string;
  note: string;
}

export interface Eligibility {
  verdict: FitLevel;
  libelle: string;
  points: FitGap[];
  verifieLe: string | null;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function parseGap(raw: unknown): FitGap | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const exigence = text(g.exigence);
  if (!exigence || !STATUSES.includes(g.statut as string)) return null;
  const niveau = LEVELS.includes(g.niveau as string)
    ? (g.niveau as FitLevel)
    : g.bloquant === true
      ? "hors_cible"
      : g.preavis === true
        ? "a_risque"
        : "ok";
  return { exigence, statut: g.statut as FitStatus, niveau, citation: text(g.citation), note: text(g.note) };
}

/** `null` = jamais analysée (pas de ligne d'éligibilité) — ne pas confondre avec « rien ne bloque ». */
export function parseEligibility(row: {
  fit_verdict?: unknown;
  fit_gaps?: unknown;
  fit_checked_at?: unknown;
}): Eligibility | null {
  if (!LEVELS.includes(row.fit_verdict as string)) return null;
  const points = Array.isArray(row.fit_gaps) ? row.fit_gaps.map(parseGap).filter((g): g is FitGap => g !== null) : [];
  const verdict = row.fit_verdict as FitLevel;
  return { verdict, libelle: ELIGIBILITY_LABELS[verdict], points, verifieLe: text(row.fit_checked_at) || null };
}
