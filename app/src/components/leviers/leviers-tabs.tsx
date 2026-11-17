/** Leviers : la liste des leviers et la veille compétences, deux onglets qui sont deux adresses. */
import Link from "next/link";

export function LeviersTabs({ current }: { current: "leviers" | "veille" }) {
  const tab = (key: "leviers" | "veille", href: string, label: string) => (
    <Link href={href} className={current === key ? "on" : undefined} aria-current={current === key ? "page" : undefined}>
      {label}
    </Link>
  );
  return (
    <nav className="lvt" aria-label="Leviers">
      {tab("leviers", "/leviers", "Mes leviers")}
      {tab("veille", "/leviers/veille", "Veille compétences")}
    </nav>
  );
}
