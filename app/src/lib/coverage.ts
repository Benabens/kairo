/**
 * Garde-fou de couverture des firmes de tête (`scraper/coverage_guard.py`) : le rapport que
 * l'ingestion joint au journal des scans (`scrape_run.source_metrics.coverage`), lu par
 * Réglages pour le seul propriétaire (le journal est fermé aux autres comptes par la RLS).
 *
 * Une firme y figure quand Kairo ne tient aucun stage de sa page carrière et que sa source
 * officielle est en panne depuis plusieurs jours (`stale`), n'existe pas (`uncovered`, avec la
 * raison), ou se suit à la main par décision écrite (`manual` : robots.txt, défi anti-robot…).
 */

export type CoverageGapKind = "stale" | "uncovered" | "manual";

export interface CoverageGap {
  firm: string;
  kind: CoverageGapKind;
  reason: string;
  /** Stages ouverts venus de sa page carrière. */
  direct: number;
  /** Stages ouverts repris d'un agrégateur (LinkedIn, Indeed). */
  copies: number;
  lastOkAt: string | null;
}

export interface CoverageReport {
  checkedAt: string;
  staleDays: number;
  gaps: CoverageGap[];
}

const PROPER_NAMES: Record<string, string> = { avature: "Avature", citadel: "Citadel" };

export function coverageFirm(name: string): string {
  const clean = name.trim();
  return PROPER_NAMES[clean.toLowerCase()] ?? clean;
}

export function coverageReason(reason: string): string {
  const clean = reason.trim();
  return /(?:HTTPStatusError|ConnectError|TimeoutException|Traceback|\b5\d\d\b)/i.test(clean)
    ? "la source ne répond pas pour l'instant"
    : clean;
}

const KINDS: readonly string[] = ["stale", "uncovered", "manual"];

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function gapFrom(value: unknown): CoverageGap | null {
  const row = record(value);
  if (!row || typeof row.firm !== "string" || !row.firm || !KINDS.includes(String(row.kind))) return null;
  return {
    firm: row.firm,
    kind: row.kind as CoverageGapKind,
    reason: typeof row.reason === "string" ? row.reason : "",
    direct: count(row.direct),
    copies: count(row.copies),
    lastOkAt: typeof row.last_ok_at === "string" ? row.last_ok_at : null,
  };
}

/** Le rapport d'un run, d'après ses métriques (`source_metrics`) ; null s'il n'en porte pas. */
export function coverageFrom(metrics: unknown): CoverageReport | null {
  const report = record(record(metrics)?.coverage);
  if (!report || typeof report.checked_at !== "string") return null;
  const gaps = Array.isArray(report.gaps) ? report.gaps.map(gapFrom) : [];
  return {
    checkedAt: report.checked_at,
    staleDays: count(report.stale_days),
    gaps: gaps.filter((gap): gap is CoverageGap => gap !== null),
  };
}

/** Le relevé le plus récent parmi les runs du journal. */
export function latestCoverage(runs: { coverage: CoverageReport | null }[]): CoverageReport | null {
  let latest: CoverageReport | null = null;
  for (const run of runs) {
    if (run.coverage && (!latest || run.coverage.checkedAt > latest.checkedAt)) latest = run.coverage;
  }
  return latest;
}
