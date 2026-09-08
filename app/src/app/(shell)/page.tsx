import type { Metadata } from "next";
import { Today } from "@/components/today/today";

export const metadata: Metadata = { title: "Aujourd'hui" };

export default function HomePage() {
  return <Today />;
}
