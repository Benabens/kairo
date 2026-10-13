import type { Metadata } from "next";
import Link from "next/link";
import { KairoLockup } from "@/components/shell/brand";

export const metadata: Metadata = { title: "Aide" };

/** Pages d'aide (hors shell, pour un compte connecté) : même gabarit de lecture que les pages légales. */
export default function HelpLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="legal-wrap">
      <article className="legal panel">
        <header className="legal-head">
          <Link href="/" aria-label="Kairo — retour à l'app"><KairoLockup height={22} /></Link>
        </header>
        {children}
      </article>
    </main>
  );
}
