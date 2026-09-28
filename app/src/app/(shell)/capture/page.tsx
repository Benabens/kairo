import type { Metadata } from "next";
import { Suspense } from "react";
import { CaptureWorkspace } from "@/components/reseau/capture-workspace";

export const metadata: Metadata = { title: "Capture" };

export default function CapturePage() {
  // ?text= (Capture sur ce contact, partage) : useSearchParams exige une frontière Suspense.
  return (
    <Suspense fallback={null}>
      <CaptureWorkspace />
    </Suspense>
  );
}
