import Link from "next/link";
import { ADMIN_HREF } from "@/lib/admin/morning";

/** Les onglets de l'administration, un segment d'URL chacun (« Ce matin » = /admin). */
export const ADMIN_TABS = [
  { key: "matin", label: "Ce matin", href: ADMIN_HREF.matin },
  { key: "comptes", label: "Comptes", href: ADMIN_HREF.comptes },
  { key: "argent", label: "Argent", href: ADMIN_HREF.argent },
  { key: "ia", label: "IA", href: ADMIN_HREF.ia },
  { key: "sante", label: "Santé", href: ADMIN_HREF.sante },
] as const;

export type AdminTab = (typeof ADMIN_TABS)[number]["key"];

/** En-tête d'une page : son titre, une ligne de contexte, puis les onglets. Sans `current` (Support et
 *  Journal, admin v3 : des pages sans onglet), les cinq onglets restent là pour revenir, aucun n'est courant. */
export function AdminHeader({ title, sub, current }: { title: string; sub?: React.ReactNode; current?: AdminTab }) {
  return (
    <header className="adm-head adm-head-tabs">
      <div className="adm-title">
        <h1>{title}</h1>
        {sub ? <p className="adm-sub">{sub}</p> : null}
      </div>
      <nav className="adm-tabs" aria-label="Sections de l’administration">
        {ADMIN_TABS.map((t) => (
          <Link key={t.key} href={t.href} className="adm-tab" aria-current={t.key === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
