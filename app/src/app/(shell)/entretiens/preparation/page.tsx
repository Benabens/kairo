import type { Metadata } from "next";
import { PrepIndex } from "@/components/prep/prep-index";
import { fetchInterviews } from "@/lib/interviews/actions";
import { resolveCompany, type CompanyEntry } from "@/lib/prep/catalog";

export const metadata: Metadata = { title: "Préparation" };

export default async function PreparationPage() {
  // Mes entreprises : celles de mes entretiens que le catalogue reconnaît (alias explicites).
  const list = await fetchInterviews();
  const mine = new Map<string, { entry: CompanyEntry; count: number }>();
  for (const i of list.available ? list.value : []) {
    const entry = resolveCompany(i.company);
    if (entry) mine.set(entry.key, { entry, count: (mine.get(entry.key)?.count ?? 0) + 1 });
  }
  const counts = list.available ? { mine: list.value.length, questions: list.value.reduce((n, i) => n + i.exerciseCount, 0) } : undefined;
  return <PrepIndex mine={[...mine.values()]} counts={counts} />;
}
