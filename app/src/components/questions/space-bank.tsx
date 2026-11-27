"use client";

/**
 * Un espace de l'Entraînement (`/entrainement/technique|fit|code`) : ses questions, ce qui revient
 * aujourd'hui et la séance, recalculés dans le navigateur quand le filtre de l'adresse change
 * (`useBankFilter`) — sans redemander la page.
 */
import Link from "next/link";
import { useMemo } from "react";
import type { Question } from "@/lib/questions/model";
import { applyFilter } from "@/lib/questions/bank";
import type { ReviewRow } from "@/lib/training/items";
import { itemsOfBank } from "@/lib/training/items";
import { standing, type Space } from "@/lib/training/plan";
import type { RealQuestion } from "@/lib/training/real-questions";
import { catalogueFor } from "@/lib/training/session";
import { StandingLine } from "@/components/training/standing-page";
import { Icon } from "@/components/ui/icons";
import { QuestionsPage } from "./questions-page";
import { useBankFilter } from "./bank-url";

export function SpaceBank({
  space,
  title,
  summary,
  questions,
  passages,
  today,
  catalogue,
  stateAvailable,
  profileKeys,
}: {
  space: Space;
  title: string;
  summary: string;
  questions: Question[];
  passages: ReviewRow[];
  today: string;
  /** Les questions vues en vrai de l'espace (vide si l'entraînement n'est pas disponible). */
  catalogue: RealQuestion[];
  stateAvailable: boolean;
  profileKeys: string[];
}) {
  const { filter } = useBankFilter(space);
  const { counts, sessionCount, seen } = useMemo(() => {
    const shown = catalogueFor(catalogue, filter);
    const mine = questions.filter((q) => q.space === space);
    return {
      counts: standing(itemsOfBank(mine, passages, shown), today).bySpace[space],
      sessionCount: applyFilter(questions, filter).length + shown.length,
      seen: shown.length,
    };
  }, [catalogue, filter, questions, passages, today, space]);
  return (
    <QuestionsPage
      questions={questions}
      space={space}
      stateAvailable={stateAvailable}
      profileKeys={profileKeys}
      title={title}
      summary={summary}
      standing={<StandingLine counts={counts} />}
      sessionCount={sessionCount}
      empty={
        <section className="dcard">
          <p className="dempty">
            Aucune de tes questions n&apos;est rangée ici pour l&apos;instant. Note un entretien : chacune de ses questions arrive dans son
            espace, et tu peux la déplacer depuis sa fiche.
            {seen ? " Les questions vues en vrai chez de vraies firmes (Leviers › Vues en vrai) arrivent déjà dans tes séances." : ""}
          </p>
          <div className="dcard-foot">
            <Link className="btn btn-ghost btn-sm" href="/entretiens">
              <Icon name="plus" size={14} /> Noter un entretien
            </Link>
          </div>
        </section>
      }
    />
  );
}
