import type { Metadata } from "next";
import { QuestionsUnavailable } from "@/components/questions/bank-frame";
import { TrainingFrame } from "@/components/questions/space-nav";
import { itemViews, StandingPage } from "@/components/training/standing-page";
import { fetchBank } from "@/lib/questions/actions";
import { SERIES_SIZE } from "@/lib/questions/bank";
import { itemsOfBank, lastPassages } from "@/lib/training/items";
import { standing } from "@/lib/training/plan";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";

export const metadata: Metadata = { title: "Où j'en suis" };

/** L'accueil de l'Entraînement : le même état que l'outil MCP `ou_j_en_suis`. */
export default async function StandingRoute() {
  const bank = await fetchBank();
  if (!bank.available) return <QuestionsUnavailable current="standing" />;
  const catalogue = bank.trainingAvailable ? REAL_QUESTIONS : [];
  const items = itemsOfBank(bank.questions, bank.passages, catalogue);
  const passed = lastPassages(bank.passages);
  const unseenReal = catalogue.filter((q) => !passed.has(q.key)).length;
  return (
    <TrainingFrame current="standing">
      <StandingPage
        st={standing(items, bank.today)}
        items={items}
        views={itemViews(bank.questions, catalogue)}
        passages={bank.passages}
        today={bank.today}
        unseenReal={unseenReal}
        sessionCount={Math.min(SERIES_SIZE, bank.questions.length + unseenReal)}
      />
    </TrainingFrame>
  );
}
