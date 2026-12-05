import Link from "next/link";
import { LEGAL_LINKS, LEGAL_LINKS_EN, LEGAL_PATHS, LEGAL_PATHS_EN } from "@/lib/legal";
import { MCP_PAGE_URL, MCP_PAGE_URL_FR } from "@/lib/mcp/page";

/** Les pages publiques du pied : les pages légales, puis « Kairo dans ton assistant » (la page MCP de la landing, 27/11). */
const FOOTER_LINKS = [...LEGAL_LINKS, { href: MCP_PAGE_URL_FR, label: "Kairo dans ton assistant" }];
const FOOTER_LINKS_EN = [...LEGAL_LINKS_EN, { href: MCP_PAGE_URL, label: "Kairo in your assistant" }];

/**
 * Pied discret : mentions, CGU, CGV, confidentialité, cookies, MCP — réutilisable (login, Réglages, landing).
 * `entry` (connexion, paiement) : sans la page de l'extension, que l'accueil ne mentionne pas (Ben, 15/11).
 */
export function LegalFooter({ className = "", entry = false, lang = "fr" }: { className?: string; entry?: boolean; lang?: "fr" | "en" }) {
  const all = lang === "en" ? FOOTER_LINKS_EN : FOOTER_LINKS;
  const extension = lang === "en" ? LEGAL_PATHS_EN.extension : LEGAL_PATHS.extension;
  const links = entry ? all.filter((l) => l.href !== extension) : all;
  return (
    <nav className={`legal-footer ${className}`.trim()} aria-label={lang === "en" ? "Legal information and help" : "Informations légales et aide"}>
      {links.map((l, i) => (
        <span key={l.href}>
          {i > 0 ? <span className="sep" aria-hidden="true">·</span> : null}
          {/^https?:/.test(l.href) ? <a href={l.href}>{l.label}</a> : <Link href={l.href}>{l.label}</Link>}
        </span>
      ))}
    </nav>
  );
}
