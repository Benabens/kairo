/** Le cadre des pages Questions : la colonne secondaire de l'Entraînement et ses compteurs. */
import type { ReactNode } from "react";
import { facets, filterTitle } from "@/lib/questions/bank";
import { QUESTIONS_UNAVAILABLE, type BankRead } from "@/lib/questions/db";
import type { BankFilter, BankSort } from "@/lib/questions/model";
import { profileTags, tagLabel } from "@/lib/questions/tags";
import { BankFacets, TrainingFrame, type TrainingSection } from "./space-nav";

export function BankFrame({
  bank,
  filter,
  sort,
  current,
  children,
}: {
  bank: Extract<BankRead, { available: true }>;
  filter: BankFilter;
  sort: BankSort;
  /** La section allumée dans la colonne (par défaut : l'espace du filtre). */
  current?: TrainingSection;
  children: ReactNode;
}) {
  // Les compteurs de la colonne : ceux de l'espace de la page (ou de toutes les questions).
  const pool = filter.space ? bank.questions.filter((q) => q.space === filter.space) : bank.questions;
  const f = facets(pool, profileTags(bank.profileLanguages));
  return (
    <TrainingFrame
      current={current ?? filter.space ?? "questions"}
      browse={pool.length ? <BankFacets facets={f} filter={filter} sort={sort} /> : null}
      browseLabel={filterTitle(filter, (k) => tagLabel(k))}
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
