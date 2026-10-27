/** Le cadre des pages Questions : la colonne secondaire d'Entretiens et ses compteurs. */
import type { ReactNode } from "react";
import { facets, filterTitle } from "@/lib/questions/bank";
import type { BankRead } from "@/lib/questions/db";
import type { BankFilter, BankSort } from "@/lib/questions/model";
import { profileTagKeys, tagLabel } from "@/lib/questions/tags";
import { BankFacets, EntretiensFrame } from "./entretiens-nav";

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
  const f = facets(bank.questions, profileTagKeys(bank.profileLanguages));
  return (
    <EntretiensFrame
      current="questions"
      counts={{ mine: bank.interviewCount, questions: bank.questions.length }}
      browse={bank.questions.length ? <BankFacets facets={f} filter={filter} sort={sort} /> : null}
      browseLabel={filterTitle(filter, (k) => tagLabel(k))}
    >
      {children}
    </EntretiensFrame>
  );
}

export function QuestionsUnavailable() {
  return (
    <EntretiensFrame current="questions">
      <section className="panel">
        <p className="iv-unavail" role="status">Les questions ne sont pas encore disponibles. Réessaie plus tard.</p>
      </section>
    </EntretiensFrame>
  );
}
