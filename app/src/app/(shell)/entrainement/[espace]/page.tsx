import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BankFrame, QuestionsUnavailable } from "@/components/questions/bank-frame";
import { QuestionsPage } from "@/components/questions/questions-page";
import { RealList } from "@/components/training/real-list";
import { StandingLine } from "@/components/training/standing-page";
import { Icon } from "@/components/ui/icons";
import { fetchBank } from "@/lib/questions/actions";
import { applyFilter, parseFilter } from "@/lib/questions/bank";
import { profileTags } from "@/lib/questions/tags";
import { itemsOfBank } from "@/lib/training/items";
import { isSpace, SPACE_LABELS, standing, type Space } from "@/lib/training/plan";
import { REAL_QUESTIONS } from "@/lib/training/real-questions";
import { catalogueFor } from "@/lib/training/session";

/** Ce qu'on travaille dans chaque espace, en une phrase. */
const SUMMARY: Record<Space, string> = {
  technique: "Les questions techniques posées à l'oral : concepts, probabilités, systèmes, marchés. Explique à voix haute, puis note ta réponse.",
  fit: "Présente-toi, pourquoi cette firme, une fois où… : les questions sur toi, ton parcours et tes projets. Réponds comme en entretien, puis note-toi.",
  code: "Les exercices à coder, en test en ligne ou en entretien. Écris la solution (dans S'entraîner, ou sur la plateforme d'origine), puis note-toi.",
};

type Props = { params: Promise<{ espace: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { espace } = await params;
  return { title: isSpace(espace) ? SPACE_LABELS[espace] : "Entraînement" };
}

export default async function SpaceRoute({ params, searchParams }: Props) {
  const [{ espace }, sp, bank] = await Promise.all([params, searchParams, fetchBank()]);
  if (!isSpace(espace)) notFound();
  if (!bank.available) return <QuestionsUnavailable current={espace} />;
  const parsed = parseFilter(sp);
  const filter = { ...parsed.filter, space: espace };
  const catalogue = bank.trainingAvailable ? catalogueFor(REAL_QUESTIONS, filter) : [];
  const counts = standing(
    itemsOfBank(
      bank.questions.filter((q) => q.space === espace),
      bank.passages,
      catalogue,
    ),
    bank.today,
  ).bySpace[espace];
  return (
    <BankFrame bank={bank} filter={filter} sort={parsed.sort}>
      <QuestionsPage
        questions={bank.questions}
        filter={filter}
        sort={parsed.sort}
        stateAvailable={bank.stateAvailable}
        profileKeys={[...profileTags(bank.profileLanguages).keys()]}
        title={SPACE_LABELS[espace]}
        summary={SUMMARY[espace]}
        standing={<StandingLine counts={counts} />}
        sessionCount={applyFilter(bank.questions, filter).length + catalogue.length}
        empty={
          <section className="dcard">
            <p className="dempty">
              Aucune de tes questions n&apos;est rangée ici pour l&apos;instant. Note un entretien : chacune de ses questions arrive dans son
              espace, et tu peux la déplacer depuis sa fiche.{catalogue.length ? " Les questions vues en vrai ci-dessous se travaillent déjà." : ""}
            </p>
            <div className="dcard-foot">
              <Link className="btn btn-ghost btn-sm" href="/entretiens">
                <Icon name="plus" size={14} /> Noter un entretien
              </Link>
            </div>
          </section>
        }
      >
        <RealList questions={catalogue} passages={bank.passages} today={bank.today} />
      </QuestionsPage>
    </BankFrame>
  );
}
