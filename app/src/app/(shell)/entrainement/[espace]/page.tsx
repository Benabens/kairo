import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BankFrame, QuestionsUnavailable } from "@/components/questions/bank-frame";
import { SpaceBank } from "@/components/questions/space-bank";
import { fetchBank } from "@/lib/questions/actions";
import { EMPTY_FILTER } from "@/lib/questions/model";
import { profileTags } from "@/lib/questions/tags";
import { isSpace, SPACE_LABELS, type Space } from "@/lib/training/plan";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";
import { catalogueFor } from "@/lib/training/session";

/** Ce qu'on travaille dans chaque espace, en une phrase. */
const SUMMARY: Record<Space, string> = {
  technique: "Les questions techniques posées à l'oral : concepts, probabilités, systèmes, marchés. Explique à voix haute, puis note ta réponse.",
  fit: "Présente-toi, pourquoi cette firme, une fois où… : les questions sur toi, ton parcours et tes projets. Réponds comme en entretien, puis note-toi.",
  code: "Les exercices à coder, en test en ligne ou en entretien. Écris la solution (dans S'entraîner, ou sur la plateforme d'origine), puis note-toi.",
};

type Props = { params: Promise<{ espace: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { espace } = await params;
  return { title: isSpace(espace) ? SPACE_LABELS[espace] : "Entraînement" };
}

/**
 * La page ne lit pas la requête : compétence, épreuve, état, tri et recherche se posent dans le
 * navigateur (`SpaceBank`, `useBankFilter`) sur la banque déjà là — changer de filtre ne redemande
 * rien (chantier fluidité, 24/11/2026).
 */
export default async function SpaceRoute({ params }: Props) {
  const [{ espace }, bank] = await Promise.all([params, fetchBank()]);
  if (!isSpace(espace)) notFound();
  if (!bank.available) return <QuestionsUnavailable current={espace} />;
  const filter = { ...EMPTY_FILTER, space: espace };
  return (
    <BankFrame bank={bank} filter={filter} pathSpace={espace}>
      <SpaceBank
        space={espace}
        title={SPACE_LABELS[espace]}
        summary={SUMMARY[espace]}
        questions={bank.questions}
        // Les colonnes du calcul seulement (pas les retours écrits) : c'est ce qui part au navigateur.
        passages={bank.passages.map((p) => ({
          exerciseId: p.exerciseId,
          realKey: p.realKey,
          grade: p.grade,
          reviewedOn: p.reviewedOn,
          reviewedAt: p.reviewedAt,
          stability: p.stability,
          difficulty: p.difficulty,
          dueOn: p.dueOn,
        }))}
        today={bank.today}
        catalogue={bank.trainingAvailable ? catalogueFor(REAL_QUESTIONS, filter) : []}
        stateAvailable={bank.stateAvailable}
        profileKeys={[...profileTags(bank.profileLanguages).keys()]}
      />
    </BankFrame>
  );
}
