import type { Metadata } from "next";
import { Suspense } from "react";
import { CvPrint } from "@/components/cv/print";

export const metadata: Metadata = { title: "Mon CV — à imprimer" };

export default function CvPrintPage() {
  return (
    <Suspense fallback={null}>
      <CvPrint />
    </Suspense>
  );
}
