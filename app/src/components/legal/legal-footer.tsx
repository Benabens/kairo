import Link from "next/link";
import { LEGAL_LINKS } from "@/lib/legal";

/** Les pages publiques du pied : les pages légales, puis « Kairo dans ton assistant » (/mcp). */
const FOOTER_LINKS = [...LEGAL_LINKS, { href: "/mcp", label: "Kairo dans ton assistant" }];

/** Pied discret : mentions, CGU, CGV, confidentialité, cookies, MCP — réutilisable (login, Réglages, landing). */
export function LegalFooter({ className = "" }: { className?: string }) {
  return (
    <nav className={`legal-footer ${className}`.trim()} aria-label="Informations légales et aide">
      {FOOTER_LINKS.map((l, i) => (
        <span key={l.href}>
          <Link href={l.href}>{l.label}</Link>
          {i < FOOTER_LINKS.length - 1 ? <span className="sep" aria-hidden="true">·</span> : null}
        </span>
      ))}
    </nav>
  );
}
