import Link from "next/link";
import { LEGAL_LINKS, LEGAL_PATHS } from "@/lib/legal";
import { MCP_PAGE_URL_FR } from "@/lib/mcp/page";

/** Les pages publiques du pied : les pages légales, puis « Kairo dans ton assistant » (la page MCP de la landing, 27/11). */
const FOOTER_LINKS = [...LEGAL_LINKS, { href: MCP_PAGE_URL_FR, label: "Kairo dans ton assistant" }];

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
          {i > 0 ? <span className="sep" aria-hidden="true">·</span> : null}
          {/* Sans préchargement : six pages lues dès l'affichage de la connexion (~50 Ko au téléphone) pour des liens
              rarement suivis ; le clic les lit (chantier chargement, 27/11/2026). */}
          <Link href={l.href} prefetch={false}>{l.label}</Link>
        </span>
      ))}
    </nav>
  );
}
