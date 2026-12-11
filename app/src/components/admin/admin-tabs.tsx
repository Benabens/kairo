import Link from "next/link";

/** Les onglets de l'administration, un segment d'URL chacun (« Ce matin » = /admin). */
export const ADMIN_TABS = [
  { key: "matin", label: "Ce matin", href: "/admin" },
  { key: "comptes", label: "Comptes", href: "/admin/comptes" },
  { key: "argent", label: "Argent", href: "/admin/argent" },
  { key: "ia", label: "IA", href: "/admin/ia" },
  { key: "sante", label: "Santé", href: "/admin/sante" },
] as const;

export type AdminTab = (typeof ADMIN_TABS)[number]["key"];

/** En-tête d'un onglet : son titre, une ligne de contexte, puis les onglets. */
export function AdminHeader({ title, sub, current }: { title: string; sub?: React.ReactNode; current: AdminTab }) {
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
