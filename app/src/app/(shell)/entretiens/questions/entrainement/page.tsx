import type { Metadata } from "next";
import { QuestionsUnavailable } from "@/components/questions/bank-frame";
import { PracticeDeck } from "@/components/questions/practice-deck";
import { fetchAnswers, fetchBank } from "@/lib/questions/actions";
import { applyFilter, filterQuery, filterTitle, parseFilter, practiceSeries, SERIES_SIZE } from "@/lib/questions/bank";
import { tagLabel } from "@/lib/questions/tags";

export const metadata: Metadata = { title: "S'entraîner" };

/** Taille d'une série : celle de l'adresse (?n=5, 20…), sinon SERIES_SIZE. */
function seriesSize(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : SERIES_SIZE;
}

export default async function PracticeRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [bank, sp] = await Promise.all([fetchBank(), searchParams]);
  if (!bank.available) return <QuestionsUnavailable />;
  const { filter, sort } = parseFilter(sp);
  const pool = applyFilter(bank.questions, filter);
  const series = pool.length ? practiceSeries(pool, seriesSize(sp.n)) : [];
  const answers = await fetchAnswers(series.map((q) => q.id));
  const query = filterQuery(filter, sort);
  return (
    <PracticeDeck
      key={typeof sp.serie === "string" ? sp.serie : "serie"}
      series={series}
      answers={answers}
      title={filterTitle(filter, (k) => tagLabel(k))}
      listHref={`/entretiens/questions${query}`}
      againHref={`/entretiens/questions/entrainement${query}`}
      stateAvailable={bank.stateAvailable}
    />
  );
}
