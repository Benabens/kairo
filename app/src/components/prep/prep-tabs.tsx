/** Les deux vues d'Entretiens : mes entretiens passés, et la préparation par entreprise. */
import Link from "next/link";

export function PrepTabs({ current }: { current: "mine" | "prep" }) {
  return (
    <nav className="seg prep-tabs" aria-label="Entretiens">
      <Link href="/entretiens" aria-current={current === "mine" ? "page" : undefined} className={current === "mine" ? "on" : undefined}>
        Mes entretiens
      </Link>
      <Link href="/entretiens/preparation" aria-current={current === "prep" ? "page" : undefined} className={current === "prep" ? "on" : undefined}>
        Préparation
      </Link>
    </nav>
  );
}
