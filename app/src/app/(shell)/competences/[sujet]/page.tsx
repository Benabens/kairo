import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SubjectsScreen } from "@/components/subjects/subjects-screen";
import { isTagKey } from "@/lib/questions/tags";

type Props = { params: Promise<{ sujet: string }> };

/** La clé du sujet dans l'adresse (« c%2B%2B » → « c++ ») ; null si elle n'a pas la forme d'une clé. */
function keyOf(raw: string): string | null {
  try {
    const key = decodeURIComponent(raw);
    return isTagKey(key) ? key : null;
  } catch {
    return null;
  }
}

export const metadata: Metadata = { title: "Mes compétences" };

export default async function SubjectRoute({ params }: Props) {
  const key = keyOf((await params).sujet);
  if (!key) notFound();
  return <SubjectsScreen subject={key} />;
}
