import type { Metadata } from "next";
import { BankFrame, QuestionsUnavailable } from "@/components/questions/bank-frame";
import { QuestionsPage } from "@/components/questions/questions-page";
import { fetchBank } from "@/lib/questions/actions";
import { parseFilter } from "@/lib/questions/bank";
import { profileTags } from "@/lib/questions/tags";

export const metadata: Metadata = { title: "Toutes les questions" };

/** Toutes mes questions, tous espaces : la recherche d'une question précise. */
export default async function QuestionsRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Lu au serveur, sous la session du compte (RLS) : l'écran arrive rempli.
  const [bank, params] = await Promise.all([fetchBank(), searchParams]);
  if (!bank.available) return <QuestionsUnavailable />;
  // L'espace de la requête fixe la colonne ; le reste du filtre se pose dans le navigateur.
  const { filter } = parseFilter(params);
  return (
    <BankFrame bank={bank} filter={filter}>
      <QuestionsPage
        questions={bank.questions}
        stateAvailable={bank.stateAvailable}
        profileKeys={[...profileTags(bank.profileLanguages).keys()]}
        title="Toutes les questions"
        summary="Les questions de tous tes entretiens et tests, des trois espaces à la fois. Pour en retrouver une, cherche ou filtre."
      />
    </BankFrame>
  );
}
