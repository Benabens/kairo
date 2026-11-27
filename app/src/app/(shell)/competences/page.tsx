import type { Metadata } from "next";
import { SubjectsScreen } from "@/components/subjects/subjects-screen";

export const metadata: Metadata = { title: "Mes compétences" };

export default function SubjectsRoute() {
  return <SubjectsScreen subject={null} />;
}
