import Link from "next/link";
import { LEGAL_LINKS } from "@/lib/legal";

/** Pied discret : mentions légales, CGV, confidentialité — réutilisable (login, Réglages, future landing). */
export function LegalFooter({ className = "" }: { className?: string }) {
  return (
    <nav className={`legal-footer ${className}`.trim()} aria-label="Informations légales">
      {LEGAL_LINKS.map((l, i) => (
        <span key={l.href}>
          {i > 0 ? <span className="sep" aria-hidden="true">·</span> : null}
          <Link href={l.href}>{l.label}</Link>
        </span>
      ))}
    </nav>
  );
}
