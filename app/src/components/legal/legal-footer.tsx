import Link from "next/link";
import { LEGAL_LINKS } from "@/lib/legal";

/** Pied discret : mentions, CGU, CGV, confidentialité, cookies — réutilisable (login, Réglages, landing). */
export function LegalFooter({ className = "" }: { className?: string }) {
  return (
    <nav className={`legal-footer ${className}`.trim()} aria-label="Informations légales">
      {LEGAL_LINKS.map((l, i) => (
        <span key={l.href}>
          <Link href={l.href}>{l.label}</Link>
          {i < LEGAL_LINKS.length - 1 ? <span className="sep" aria-hidden="true">·</span> : null}
        </span>
      ))}
    </nav>
  );
}
