/** Le cadre des pages Questions : la colonne secondaire de l'Entraînement et ses compteurs. */
import type { ReactNode } from "react";
import { facets, filterTitle } from "@/lib/questions/bank";
import { QUESTIONS_UNAVAILABLE, type BankRead } from "@/lib/questions/db";
import type { BankFilter, BankSort } from "@/lib/questions/model";
import { profileTags, tagLabel } from "@/lib/questions/tags";
import { BankFacets, TrainingFrame } from "./space-nav";

export function BankFrame({
  bank,
  filter,
  sort,
  children,
}: {
  bank: Extract<BankRead, { available: true }>;
  filter: BankFilter;
  sort: BankSort;
  children: ReactNode;
}) {
  const f = facets(bank.questions, profileTags(bank.profileLanguages));
  return (
    <TrainingFrame
      current="questions"
      counts={{ questions: bank.questions.length }}
      browse={bank.questions.length ? <BankFacets facets={f} filter={filter} sort={sort} /> : null}
      browseLabel={filterTitle(filter, (k) => tagLabel(k))}
    >
      {children}
    </TrainingFrame>
  );
}

export function QuestionsUnavailable() {
  return (
    <TrainingFrame current="questions">
      <section className="panel">
        <p className="iv-unavail" role="status">{QUESTIONS_UNAVAILABLE}</p>
      </section>
    </TrainingFrame>
  );
}
