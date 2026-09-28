import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { CapturePage } from "@/components/reseau/capture-page";

export const metadata: Metadata = { title: "Noter une rencontre" };
export const viewport: Viewport = { themeColor: "#0a0b0e", width: "device-width", initialScale: 1 };

/**
 * Capture au téléphone : HORS du shell — pas de bootstrap des 15 000 offres,
 * la page est prête tout de suite. Servie à la place de /capture quand
 * l'appareil est un téléphone (réécriture dans next.config.ts : l'adresse
 * reste /capture, raccourci PWA et partage compris). Le middleware exige la
 * session comme partout.
 */
export default function Capture() {
  return (
    <Suspense fallback={null}>
      <CapturePage />
    </Suspense>
  );
}
