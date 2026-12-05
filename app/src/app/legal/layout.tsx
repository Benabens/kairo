import type { Metadata } from "next";
import Link from "next/link";
import { KairoLockup } from "@/components/shell/brand";
import { LegalFooter } from "@/components/legal/legal-footer";
import { LegalLangSwitch } from "@/components/legal/lang-switch";
import { LEGAL_UPDATED } from "@/lib/legal";

export const metadata: Metadata = { title: "Legal information" };

const UPDATED = new Date(LEGAL_UPDATED).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * Public legal pages in English (outside the shell, no session needed): `/legal/*`, the default
 * language of Kairo's public pages, like the landing. French: `/fr/legal/*`.
 */
export default function LegalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="legal-wrap" lang="en">
      <article className="legal panel">
        <header className="legal-head">
          <Link href="/login" aria-label="Kairo — sign in"><KairoLockup height={22} /></Link>
          <p className="legal-updated">
            Last updated: <time dateTime={LEGAL_UPDATED}>{UPDATED}</time>
            <span className="sep" aria-hidden="true">·</span>
            <LegalLangSwitch to="fr" />
          </p>
        </header>
        {children}
        <LegalFooter className="legal-foot" lang="en" />
      </article>
    </main>
  );
}
