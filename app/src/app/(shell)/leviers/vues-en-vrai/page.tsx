import type { Metadata } from "next";
import Link from "next/link";
import { LeviersTabs } from "@/components/leviers/leviers-tabs";
import { RealList } from "@/components/training/real-list";
import { fetchBank } from "@/lib/questions/actions";
import { readPassages } from "@/lib/questions/db";
import { serverSupabase } from "@/lib/server-supabase";
import { SPACE_LABELS, SPACES } from "@/lib/training/plan";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";

export const metadata: Metadata = { title: "Vues en vrai" };

async function passagesNow(): Promise<{ passages: Awaited<ReturnType<typeof readPassages>>["passages"]; today: string }> {
  const sb = await serverSupabase();
  if (sb) return readPassages(sb).catch(() => ({ passages: [], today: new Date().toISOString().slice(0, 10) }));
  // Sans Supabase : la démonstration de la banque.
  const bank = await fetchBank();
  return { passages: bank.available && bank.trainingAvailable ? bank.passages : [], today: bank.available ? bank.today : new Date().toISOString().slice(0, 10) };
}

/**
 * Leviers › Vues en vrai (17/11) : les questions que des candidats disent avoir eues chez de vraies
 * firmes, chacune avec sa page. Elles vivaient en bas des espaces d'Entraînement ; elles se LISENT
 * ici, et le moteur continue de les servir en séance (après les questions de la personne).
 */
export default async function RealRoute() {
  // Seuls les passages servent ici : plus la banque entière (8 lectures, tout le texte des questions).
  const { passages, today } = await passagesNow();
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
