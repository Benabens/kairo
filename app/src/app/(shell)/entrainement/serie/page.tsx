import type { Metadata } from "next";
import { QuestionsUnavailable } from "@/components/questions/bank-frame";
import { PracticeDeck } from "@/components/questions/practice-deck";
import { fetchAnswers, fetchBank } from "@/lib/questions/actions";
import { applyFilter, filterQuery, filterTitle, listHref, parseFilter, SERIES_SIZE } from "@/lib/questions/bank";
import { tagLabel } from "@/lib/questions/tags";
import { fetchTargets } from "@/lib/training/actions";
import { lastPassages, trainingDay } from "@/lib/training/items";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";
import { catalogueFor, sessionCards } from "@/lib/training/session";

export const metadata: Metadata = { title: "Séance" };

/** Taille d'une séance : celle de l'adresse (?n=5, 20…), sinon SERIES_SIZE. */
function seriesSize(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : SERIES_SIZE;
}

export default async function PracticeRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Les firmes aimed partent avec la banque (le jour d'entraînement ne dépend que de l'horloge) ;
  // ignorées si l'entraînement n'est pas disponible.
  const [bank, sp, aimed] = await Promise.all([fetchBank(), searchParams, fetchTargets(trainingDay())]);
  if (!bank.available) return <QuestionsUnavailable />;
  const { filter, sort } = parseFilter(sp);
  const targets = bank.trainingAvailable ? aimed : [];
  // Les questions vues en vrai n'entrent que quand l'entraînement (221) garde leurs passages.
  const catalogue = bank.trainingAvailable ? catalogueFor(REAL_QUESTIONS, filter) : [];
  const cards = sessionCards({
    questions: applyFilter(bank.questions, filter),
    catalogue,
    passages: bank.passages,
    today: bank.today,
    targets,
    size: seriesSize(sp.n),
  });
  const answers = await fetchAnswers(cards.filter((c) => c.kind === "mine").map((c) => c.key));
  const last = lastPassages(bank.passages);
  return (
    <PracticeDeck
      key={typeof sp.serie === "string" ? sp.serie : "serie"}
      cards={cards}
      answers={answers}
      courses={bank.courses}
      coursesAvailable={bank.coursesAvailable}
      lastOf={Object.fromEntries(cards.map((c) => [c.key, last.get(c.key) ?? null]))}
      today={bank.today}
      title={filterTitle(filter, (k) => tagLabel(k))}
      listHref={filter.space || filter.tag || filter.company || filter.interview ? listHref(filter, sort) : "/entrainement"}
      againHref={`/entrainement/serie${filterQuery(filter, sort)}`}
      trainingAvailable={bank.trainingAvailable}
      stateAvailable={bank.stateAvailable}
    />
  );
}
