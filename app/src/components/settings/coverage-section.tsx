"use client";

import { latestCoverage, type CoverageGap } from "@/lib/coverage";
import { formatDateShort, formatRelative } from "@/lib/format";
import { useAppState } from "@/lib/store";

function counts(gap: CoverageGap): string {
  const copies = `${gap.copies} copie${gap.copies > 1 ? "s" : ""} LinkedIn / Indeed`;
  return gap.kind === "stale" && gap.lastOkAt
    ? `lue le ${formatDateShort(gap.lastOkAt)} · ${copies}`
    : copies;
}

/**
 * Réglages (propriétaire) → « Couverture des firmes de tête » : le relevé que l'ingestion joint
 * au dernier scan (`scraper/coverage_guard.py`). Une firme y figure quand Kairo ne tient aucun
 * stage de sa page carrière ET que sa source est en panne depuis plusieurs jours, ou n'existe
 * pas (avec la raison). Les pannes d'abord : ce sont elles qui ne doivent pas passer inaperçues.
 */
export function CoverageSection() {
  const state = useAppState();
  const report = latestCoverage(state.runs);
  const stale = report?.gaps.filter((gap) => gap.kind === "stale").length ?? 0;
  return (
    <section className="set-sect" id="couverture">
      <h2>Couverture des firmes de tête</h2>
      <p className="set-intro">
        Les firmes de tête dont Kairo ne tient aucun stage venu de leur page carrière, quand cette
        page n&apos;est plus lue
        {report ? ` depuis ${report.staleDays} jours` : ""} ou ne peut pas l&apos;être.
        {report ? ` Relevé ${formatRelative(report.checkedAt)}.` : ""}
      </p>
      {!report ? (
        <p className="block-empty">Pas encore de relevé : il part avec le prochain scan.</p>
      ) : report.gaps.length === 0 ? (
        <p className="block-empty">Chaque firme de tête a une source lue et à jour.</p>
      ) : (
        <div className="runs" aria-label={`${stale} source${stale > 1 ? "s" : ""} en panne`}>
          {report.gaps.map((gap) => (
            <div
              className="run-row src-row"
              data-tone={gap.kind === "stale" ? "error" : undefined}
              key={gap.firm}
            >
              <span className="when" title={gap.firm}>{gap.firm}</span>
              <span className="what">
                {gap.kind === "stale" ? "En panne : " : "Non couverte : "}
                {gap.reason}
              </span>
              <span className="trig">{counts(gap)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
