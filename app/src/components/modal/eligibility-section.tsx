import {
  eligibilityLede,
  splitGaps,
  STATUS_LABEL,
  VERDICT_LABEL,
  type Eligibility,
  type FitGap,
} from "@/lib/eligibility";
import { formatDateShort } from "@/lib/format";

/**
 * Éligibilité du compte pour l'offre : le verdict, ce qui se discute (avec la phrase de
 * l'annonce), puis les points sans difficulté, repliés. Indicatif : rien n'est écarté.
 * N'est rendue que pour une annonce analysée (`eligibility` non nulle).
 */
export function EligibilitySection({ eligibility }: { eligibility: Eligibility }) {
  const { open, met } = splitGaps(eligibility);
  const read = eligibility.checkedAt ? ` le ${formatDateShort(eligibility.checkedAt)}` : "";
  return (
    <section className="m-sect elig" aria-labelledby="elig-title">
      <h3 id="elig-title">
        Éligibilité
        <span className={`elig-verdict is-${eligibility.verdict}`}>{VERDICT_LABEL[eligibility.verdict]}</span>
      </h3>
      <p className="elig-lede">{eligibilityLede(eligibility)}</p>
      {open.length > 0 ? (
        <ul className="elig-list">
          {open.map((gap, i) => <GapItem key={i} gap={gap} />)}
        </ul>
      ) : null}
      {met.length > 0 ? (
        <details className="elig-met">
          {/* « Sans difficulté », pas « remplies » : un point au niveau ok peut n'être rempli
              qu'en partie (son état le dit, ligne par ligne). */}
          <summary>
            {met.length} point{met.length > 1 ? "s" : ""} sans difficulté
          </summary>
          <ul className="elig-list">
            {met.map((gap, i) => <GapItem key={i} gap={gap} />)}
          </ul>
        </details>
      ) : null}
      <p className="elig-foot">
        Lu dans l&apos;annonce{read}, comparé à ton profil. Indicatif : l&apos;offre reste dans ta liste.
      </p>
    </section>
  );
}

function GapItem({ gap }: { gap: FitGap }) {
  return (
    <li className={`elig-item is-${gap.level}`}>
      <div className="elig-row">
        <span className="elig-req">{gap.requirement}</span>
        <span className="elig-status">{STATUS_LABEL[gap.status]}</span>
      </div>
      {gap.note ? <p className="elig-note">{gap.note}</p> : null}
      {gap.quote ? <blockquote className="elig-quote">{gap.quote}</blockquote> : null}
    </li>
  );
}
