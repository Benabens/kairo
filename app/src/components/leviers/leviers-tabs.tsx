/** Leviers : la liste des leviers, la veille compétences et les questions vues en vrai, trois onglets qui sont trois adresses. */
import Link from "next/link";

export function LeviersTabs({ current }: { current: "leviers" | "veille" | "vues" }) {
  const tab = (key: "leviers" | "veille" | "vues", href: string, label: string) => (
    <Link href={href} className={current === key ? "on" : undefined} aria-current={current === key ? "page" : undefined}>
      {label}
    </Link>
  );
  return (
    <nav className="lvt" aria-label="Leviers">
      {tab("leviers", "/leviers", "Mes leviers")}
      {tab("veille", "/leviers/veille", "Veille compétences")}
      {tab("vues", "/leviers/vues-en-vrai", "Vues en vrai")}
    </nav>
  );
}
