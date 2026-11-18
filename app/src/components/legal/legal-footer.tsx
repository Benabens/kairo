import Link from "next/link";
import { LEGAL_LINKS, LEGAL_PATHS } from "@/lib/legal";

/** Les pages publiques du pied : les pages légales, puis « Kairo dans ton assistant » (/mcp). */
const FOOTER_LINKS = [...LEGAL_LINKS, { href: "/mcp", label: "Kairo dans ton assistant" }];

/**
 * Pied discret : mentions, CGU, CGV, confidentialité, cookies, MCP — réutilisable (login, Réglages, landing).
 * `entry` (connexion, paiement) : sans la page de l'extension, que l'accueil ne mentionne pas (Ben, 15/11).
 */
export function LegalFooter({ className = "", entry = false }: { className?: string; entry?: boolean }) {
  const links = entry ? FOOTER_LINKS.filter((l) => l.href !== LEGAL_PATHS.extension) : FOOTER_LINKS;
  return (
    <nav className={`legal-footer ${className}`.trim()} aria-label="Informations légales et aide">
      {links.map((l, i) => (
        <span key={l.href}>
          <Link href={l.href}>{l.label}</Link>
          {i < links.length - 1 ? <span className="sep" aria-hidden="true">·</span> : null}
        </span>
      ))}
    </nav>
  );
}
