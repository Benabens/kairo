"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { KairoMark } from "@/components/shell/brand";
import { saveCapture } from "@/lib/reseau/actions";
import { CaptureFlow } from "./capture-flow";

/** /capture — la Capture seule, pensée pour le téléphone (?text= prérempli : partage, raccourci). */
export function CapturePage() {
  const router = useRouter();
  const params = useSearchParams();
  const seed = [params.get("title"), params.get("text"), params.get("url")].filter(Boolean).join("\n");
  return (
    <div className="cap-page">
      <header className="cap-top">
        <Link href="/" className="cap-brand" aria-label="Kairo — accueil">
          <KairoMark size={28} />
        </Link>
        <h1>Noter une rencontre</h1>
        <Link href="/reseau" className="btn btn-ghost btn-sm">
          Réseau
        </Link>
      </header>
      <main className="cap-main">
        <CaptureFlow seed={seed} onSave={(d) => saveCapture(d)} onOpen={({ slug }) => router.push(`/reseau?c=${encodeURIComponent(slug)}`)} />
      </main>
    </div>
  );
}
