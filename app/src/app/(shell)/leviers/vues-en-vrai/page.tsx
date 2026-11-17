import type { Metadata } from "next";
import Link from "next/link";
import { LeviersTabs } from "@/components/leviers/leviers-tabs";
import { RealList } from "@/components/training/real-list";
import { fetchBank } from "@/lib/questions/actions";
import { SPACE_LABELS, SPACES } from "@/lib/training/plan";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";

export const metadata: Metadata = { title: "Vues en vrai" };

/**
 * Leviers › Vues en vrai (17/11) : les questions que des candidats disent avoir eues chez de vraies
 * firmes, chacune avec sa page. Elles vivaient en bas des espaces d'Entraînement ; elles se LISENT
 * ici, et le moteur continue de les servir en séance (après les questions de la personne).
 */
export default async function RealRoute() {
  const bank = await fetchBank();
  const passages = bank.available && bank.trainingAvailable ? bank.passages : [];
  const today = bank.available ? bank.today : new Date().toISOString().slice(0, 10);
  const counts = SPACES.map((s) => [s, REAL_QUESTIONS.filter((q) => q.space === s).length] as const).filter(([, n]) => n > 0);
  return (
    <div className="scroll">
      <main className="inbox lv-page vl-page">
        <LeviersTabs current="vues" />
        <div className="inbox-head lv-head">
          <div>
            <h1>Questions vues en vrai</h1>
            <p className="page-sum">
              Posées chez de vraies firmes, d&apos;après des retours de candidats publiés : chaque question cite sa page et le jour où elle a été lue.
              Pour les travailler, lance une séance dans l&apos;
              <Link href="/entrainement">Entraînement</Link> : elles arrivent après tes propres questions.
            </p>
            <p className="vr-counts">{counts.map(([s, n]) => `${SPACE_LABELS[s]} · ${n}`).join("   ")}</p>
          </div>
        </div>
        <RealList questions={REAL_QUESTIONS} passages={passages} today={today} />
      </main>
    </div>
  );
}
