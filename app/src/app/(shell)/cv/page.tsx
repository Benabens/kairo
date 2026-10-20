import type { Metadata } from "next";
import { Suspense } from "react";
import { CvPage } from "@/components/cv/cv-page";

export const metadata: Metadata = { title: "Mon CV" };

export default function MonCvPage() {
  // ?ligne= (la ligne ouverte) : useSearchParams exige une frontière Suspense.
  return (
    <Suspense fallback={null}>
      <CvPage />
    </Suspense>
  );
}
