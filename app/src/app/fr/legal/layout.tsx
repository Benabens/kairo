import type { Metadata } from "next";
import Link from "next/link";
import { KairoLockup } from "@/components/shell/brand";
import { LegalFooter } from "@/components/legal/legal-footer";
import { LegalLangSwitch } from "@/components/legal/lang-switch";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = { title: "Informations légales" };

const UPDATED = new Date(LEGAL_UPDATED).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });

/** Pages publiques en français (hors shell, sans session) : `/fr/legal/*`. L'anglais : `/legal/*`. */
export default function LegalLayoutFr({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="legal-wrap" lang="fr">
      <article className="legal panel">
        <header className="legal-head">
          <Link href="/login" aria-label="Kairo — connexion"><KairoLockup height={22} /></Link>
          <p className="legal-updated">
            Dernière mise à jour : <time dateTime={LEGAL_UPDATED}>{UPDATED}</time>
            <span className="sep" aria-hidden="true">·</span>
            <LegalLangSwitch to="en" />
          </p>
        </header>
        {children}
        <LegalFooter className="legal-foot" />
      </article>
    </main>
  );
}
