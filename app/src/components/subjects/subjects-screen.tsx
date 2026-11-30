/**
 * « Mes compétences » côté serveur : lit la banque de questions (leurs compétences, leur état de
 * répétition) et les sujets (cours, ajouts, lignes liées, Mon CV), assemble la liste et la page du
 * sujet ouvert (`lib/subjects/model.ts`), puis passe le tout à l'écran. Sur /competences, le sujet
 * ouvert est le plus récent de la liste de la personne (sur un téléphone, la liste seule).
 */
import { notFound } from "next/navigation";
import { fetchBank } from "@/lib/questions/actions";
import { fetchSubjects } from "@/lib/subjects/actions";
import { subjectList, subjectOrder, subjectView, visibleSubjects, type SubjectsInput } from "@/lib/subjects/model";
import { SubjectsPage } from "./subjects-page";

export async function SubjectsScreen({ subject }: { subject: string | null }) {
  const [bank, data] = await Promise.all([fetchBank(), fetchSubjects()]);
  const input: SubjectsInput = {
    questions: bank.available ? bank.questions : [],
    courses: data.courses,
    entries: data.entries,
    cvLinks: data.cvLinks,
    cvLines: data.cvLines ?? [],
  };
  const list = subjectList(input);
  const key = subject ?? subjectOrder(visibleSubjects(list, "", false))[0] ?? subjectOrder(list)[0] ?? null;
  const view = key ? subjectView(input, key) : null;
  if (subject && !view) notFound();
  return (
    <SubjectsPage
      list={list}
      view={view}
      explicit={subject !== null}
      coursesAvailable={data.coursesAvailable}
      subjectsAvailable={data.subjectsAvailable}
      hiddenAvailable={data.hiddenAvailable}
      cvAvailable={data.cvLines !== null}
    />
  );
}
