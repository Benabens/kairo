import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BankFrame, QuestionsUnavailable } from "@/components/questions/bank-frame";
import { QuestionFiche } from "@/components/questions/question-fiche";
import { fetchAnswers, fetchBank } from "@/lib/questions/actions";
import { applyFilter, filterQuery, listHref, neighbours, parseFilter, sortBank } from "@/lib/questions/bank";
import { lastPassages } from "@/lib/training/items";
import { isProposal } from "@/lib/questions/model";
import { TAGS } from "@/lib/questions/tags";

export const metadata: Metadata = { title: "Question" };

export default async function QuestionRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Les réponses de la question ne dépendent que de son identifiant : lues avec la banque, pas après.
  const { id } = await params;
  const [sp, bank, answersById] = await Promise.all([searchParams, fetchBank(), fetchAnswers([id])]);
  if (!bank.available) return <QuestionsUnavailable />;
  const question = bank.questions.find((q) => q.id === id);
  if (!question) notFound();
  const { filter, sort } = parseFilter(sp);
  // Les voisines : dans la liste d'où l'on vient (ses filtres), sinon dans toute la banque.
  const listed = sortBank(applyFilter(bank.questions, filter), sort);
  const { prev, next } = neighbours(listed.some((q) => q.id === id) ? listed : sortBank(bank.questions, sort), id);
  const answers = answersById[id] ?? [];
  const query = filterQuery(filter, sort);
  // À l'ajout : le vocabulaire de Kairo et les compétences que la personne a déjà créées.
  const created = new Set(bank.questions.flatMap((q) => q.tags.filter((t) => t.origin === "person" && !isProposal(t)).map((t) => t.label)));
  const suggestions = [...new Set([...TAGS.map((t) => t.label), ...created])].sort((a, b) => a.localeCompare(b, "fr"));
  return (
    // La colonne montre l'espace d'où l'on vient, sinon celui de la question.
    <BankFrame bank={bank} filter={filter} current={filter.space ?? question.space}>
      <QuestionFiche
        key={question.id}
        question={question}
        answers={answers}
        prev={prev ? { id: prev.id, title: prev.title } : null}
        next={next ? { id: next.id, title: next.title } : null}
        listHref={listHref(filter, sort)}
        last={lastPassages(bank.passages).get(question.id) ?? null}
        today={bank.today}
        trainingAvailable={bank.trainingAvailable}
        query={query}
        stateAvailable={bank.stateAvailable}
        suggestions={suggestions}
        courses={bank.courses}
        coursesAvailable={bank.coursesAvailable}
      />
    </BankFrame>
  );
}
