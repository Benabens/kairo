import {
  eligibilityLede,
  splitGaps,
  STATUS_LABEL,
  VERDICT_LABEL,
  type Eligibility,
  type FitGap,
} from "@/lib/eligibility";
import { formatDateShort } from "@/lib/format";
import { Icon } from "@/components/ui/icons";
import { RESEARCH_VERDICT_LABEL } from "@/lib/research";

/**
 * Éligibilité du compte pour l'offre : le verdict, ce qui se discute (avec la phrase de
 * l'annonce), puis les points sans difficulté, repliés. Indicatif : rien n'est écarté.
 * N'est rendue que pour une annonce analysée (`eligibility` non nulle).
 */
/** Un programme de recherche dit « Éligible / À vérifier / Non éligible » (CONTEXT.md). */
const RESEARCH_LEDE = {
  ok: "D'après sa page, tu peux postuler.",
  a_risque: "Un point reste à vérifier avant de postuler.",
  hors_cible: "D'après sa page, ce programme n'est pas ouvert à ton profil.",
} as const;
const RESEARCH_STATUS = { acquis: "Rempli", partiel: "À vérifier", manquant: "Non rempli" } as const;

export function EligibilitySection({ eligibility, research = false }: { eligibility: Eligibility; research?: boolean }) {
  const { open, met } = splitGaps(eligibility);
  const read = eligibility.checkedAt ? ` le ${formatDateShort(eligibility.checkedAt)}` : "";
  return (
    <section className="m-sect elig" aria-labelledby="elig-title">
      <h3 id="elig-title">
        Éligibilité
        <span className={`elig-verdict is-${eligibility.verdict}`}>
          {research ? RESEARCH_VERDICT_LABEL[eligibility.verdict] : VERDICT_LABEL[eligibility.verdict]}
        </span>
      </h3>
      <p className="elig-lede">{research ? RESEARCH_LEDE[eligibility.verdict] : eligibilityLede(eligibility)}</p>
      {open.length > 0 ? (
        <ul className="elig-list">
          {open.map((gap, i) => <GapItem key={i} gap={gap} research={research} />)}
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
            {met.map((gap, i) => <GapItem key={i} gap={gap} research={research} />)}
          </ul>
        </details>
      ) : null}
      <p className="elig-foot">
        {research ? (
          <>Lu sur la page officielle, comparé à ton profil{read} (Réglages › Études). Le programme reste dans ta liste.</>
        ) : (
          <>Lu dans l&apos;annonce{read}, comparé à ton profil. Indicatif : l&apos;offre reste dans ta liste.</>
        )}
      </p>
    </section>
  );
}

function GapItem({ gap, research }: { gap: FitGap; research: boolean }) {
  return (
    <li className={`elig-item is-${gap.level}`}>
      <div className="elig-row">
        <span className="elig-req">{gap.requirement}</span>
        <span className="elig-status">{research ? RESEARCH_STATUS[gap.status] : STATUS_LABEL[gap.status]}</span>
      </div>
      {gap.note ? <p className="elig-note">{gap.note}</p> : null}
      {gap.quote ? <blockquote className="elig-quote">{gap.quote}</blockquote> : null}
    </li>
  );
}

/**
 * Proposition « AIApply » (25/10/2026, capture design-refs/aiapply/02-fiche-offre.png) : l'éligibilité
 * dans la colonne grise de la fiche, comme les « Qualifications » de la référence — « Ce qui colle »
 * (coches vertes) puis « Écarts » (croix : rouge si hors cible, ambre si à risque), chaque point avec
 * ce que dit ton profil et la phrase de l'annonce (repliée). Les mêmes données que `EligibilitySection` :
 * rien n'est inventé, rien n'est écarté.
 */
export function FitQualifications({ eligibility }: { eligibility: Eligibility | null | undefined }) {
  if (eligibility === undefined) {
    return (
      <section className="fit-qual" aria-labelledby="fit-qual-title" aria-busy="true">
        <h3 id="fit-qual-title">Exigences</h3>
        <p className="fit-dim" role="status">Lecture de l&apos;annonce…</p>
      </section>
    );
  }
  if (eligibility === null) {
    return (
      <section className="fit-qual" aria-labelledby="fit-qual-title">
        <h3 id="fit-qual-title">Exigences</h3>
        <p className="fit-dim" role="status">Exigences pas encore lues pour cette annonce : rien à comparer à ton profil pour l&apos;instant.</p>
      </section>
    );
  }
  const { open, met } = splitGaps(eligibility);
  const read = eligibility.checkedAt ? ` le ${formatDateShort(eligibility.checkedAt)}` : "";
  return (
    <section className="fit-qual" aria-labelledby="fit-qual-title">
      <h3 id="fit-qual-title">
        Exigences
        <span className={`elig-verdict is-${eligibility.verdict}`}>{VERDICT_LABEL[eligibility.verdict]}</span>
      </h3>
      {met.length > 0 ? (
        <>
          <h4>Ce qui colle</h4>
          <ul className="fit-list">
            {met.map((gap, i) => <FitItem key={i} gap={gap} ok />)}
          </ul>
        </>
      ) : null}
      {open.length > 0 ? (
        <>
          <h4>Écarts</h4>
          <ul className="fit-list">
            {open.map((gap, i) => <FitItem key={i} gap={gap} ok={false} />)}
          </ul>
        </>
      ) : null}
      <p className="fit-foot">Lu dans l&apos;annonce{read}, comparé à ton profil. Indicatif : l&apos;offre reste dans ta liste.</p>
    </section>
  );
}

function FitItem({ gap, ok }: { gap: FitGap; ok: boolean }) {
  return (
    <li className={`fit-item${ok ? " is-match" : ` is-gap is-${gap.level}`}`}>
      <Icon name={ok ? "check-circle" : "x-circle"} size={16} className="fit-ico" />
      <div className="fit-txt">
        <span className="fit-req">
          {gap.requirement}
          {/* L'état en mots : la couleur de l'icône ne porte jamais seule l'information. */}
          <span className="fit-st">{STATUS_LABEL[gap.status]}</span>
        </span>
        {gap.note ? <span className="fit-note">{gap.note}</span> : null}
        {gap.quote ? (
          <details className="fit-quote">
            <summary>La phrase de l&apos;annonce</summary>
            <blockquote>{gap.quote}</blockquote>
          </details>
        ) : null}
      </div>
    </li>
  );
}
