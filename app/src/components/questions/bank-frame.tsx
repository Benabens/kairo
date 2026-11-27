/** Le cadre des pages Questions : la colonne secondaire de l'Entraînement et ses compteurs. */
import type { ReactNode } from "react";
import { facets } from "@/lib/questions/bank";
import { QUESTIONS_UNAVAILABLE, type BankRead } from "@/lib/questions/db";
import type { BankFilter } from "@/lib/questions/model";
import { profileTags } from "@/lib/questions/tags";
import type { Space } from "@/lib/training/plan";
import { BankFacets, BrowseLabel } from "./bank-facets";
import { TrainingFrame, type TrainingSection } from "./space-nav";

export function BankFrame({
  bank,
  filter,
  pathSpace,
  current,
  children,
}: {
  bank: Extract<BankRead, { available: true }>;
  filter: BankFilter;
  /** L'espace du chemin (`/entrainement/fit`) ; ailleurs, l'espace vient de la requête. */
  pathSpace?: Space;
  /** La section allumée dans la colonne (par défaut : l'espace du filtre). */
  current?: TrainingSection;
  children: ReactNode;
}) {
  // Les compteurs de la colonne : ceux de l'espace de la page (ou de toutes les questions). Le reste
  // du filtre (compétence, état…) se lit dans le navigateur, qui le change sans revenir ici.
  const pool = filter.space ? bank.questions.filter((q) => q.space === filter.space) : bank.questions;
  const f = facets(pool, profileTags(bank.profileLanguages));
  return (
    <TrainingFrame
      current={current ?? filter.space ?? "questions"}
      browse={pool.length ? <BankFacets facets={f} space={pathSpace} /> : null}
      browseLabel={<BrowseLabel space={pathSpace} />}
    >
      {children}
    </TrainingFrame>
  );
}

export function QuestionsUnavailable({ current = "questions" }: { current?: TrainingSection }) {
  return (
    <TrainingFrame current={current}>
      <section className="panel">
        <p className="iv-unavail" role="status">{QUESTIONS_UNAVAILABLE}</p>
      </section>
    </TrainingFrame>
  );
}
