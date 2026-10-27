import type { Metadata } from "next";
import { BankFrame, QuestionsUnavailable } from "@/components/questions/bank-frame";
import { QuestionsPage } from "@/components/questions/questions-page";
import { fetchBank } from "@/lib/questions/actions";
import { parseFilter } from "@/lib/questions/bank";
import { profileTags } from "@/lib/questions/tags";

export const metadata: Metadata = { title: "Questions" };

export default async function QuestionsRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Lu au serveur, sous la session du compte (RLS) : l'écran arrive rempli.
  const [bank, params] = await Promise.all([fetchBank(), searchParams]);
  if (!bank.available) return <QuestionsUnavailable />;
  const { filter, sort } = parseFilter(params);
  return (
    <BankFrame bank={bank} filter={filter} sort={sort}>
      <QuestionsPage
        questions={bank.questions}
        filter={filter}
        sort={sort}
        stateAvailable={bank.stateAvailable}
        profileKeys={[...profileTags(bank.profileLanguages).keys()]}
      />
    </BankFrame>
  );
}
