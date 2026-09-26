import type { Metadata } from "next";
import Link from "next/link";
import { KairoLockup } from "@/components/shell/brand";
import { LegalFooter } from "@/components/legal/legal-footer";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = { title: "Informations légales" };

const UPDATED = new Date(LEGAL_UPDATED).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });

/** Pages publiques (hors shell, sans session) : mentions, CGV, confidentialité. */
export default function LegalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="legal-wrap">
      <article className="legal panel">
        <header className="legal-head">
          <Link href="/login" aria-label="Kairo — connexion"><KairoLockup height={26} /></Link>
          <p className="legal-updated">Dernière mise à jour : <time dateTime={LEGAL_UPDATED}>{UPDATED}</time></p>
        </header>
        {children}
        <LegalFooter className="legal-foot" />
      </article>
    </main>
  );
}
