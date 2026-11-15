"use client";

import { coverageFirm, coverageReason, latestCoverage, type CoverageGap, type CoverageGapKind } from "@/lib/coverage";
import { formatDateShort, formatRelative } from "@/lib/format";
import { useAppState } from "@/lib/store";

const KIND_LABELS: Record<CoverageGapKind, string> = {
  stale: "En panne : ",
  uncovered: "Non couverte : ",
  manual: "Suivie à la main : ",
};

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
  return (
    <section className="set-sect" id="couverture">
      <h2>Couverture des firmes de tête</h2>
      <p className="set-intro">
        Les firmes de tête dont Kairo ne tient aucun stage venu de leur page carrière, quand cette
        page n&apos;est plus lue
        {report ? ` depuis ${report.staleDays} jours` : ""}, ne peut pas l&apos;être, ou se suit à
        la main.
        {report ? ` Relevé ${formatRelative(report.checkedAt)}.` : ""}
      </p>
      {!report ? (
        <p className="block-empty">Pas encore de relevé : il part avec le prochain scan.</p>
      ) : report.gaps.length === 0 ? (
        <p className="block-empty">Chaque firme de tête a une source lue et à jour.</p>
      ) : (
        <div className="runs">
          {report.gaps.map((gap) => (
            <div
              className="run-row src-row"
              data-tone={gap.kind === "stale" ? "error" : undefined}
              key={gap.firm}
            >
              <span className="when" title={coverageFirm(gap.firm)}>{coverageFirm(gap.firm)}</span>
              <span className="what">
                {KIND_LABELS[gap.kind]}
                {coverageReason(gap.reason)}
              </span>
              <span className="trig">{counts(gap)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
