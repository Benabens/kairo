import Link from "next/link";
import { notRead } from "@/lib/admin/admin-core";
import { filterJournal, journalDays, journalHref, journalReading, journalViews, readJournalView } from "@/lib/admin/journal";
import { adminSupabase } from "@/lib/admin/server";
import { loadJournal } from "@/lib/admin/server-pages";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState } from "@/components/admin/block-state";
import "@/styles/admin-comptes.css";
import "@/styles/admin-pages.css";

export const metadata = { title: "Journal · Administration" };
export const dynamic = "force-dynamic";

/**
 * Journal (admin v3) : les gestes d'admin en page entière, du plus récent au plus ancien, un bloc par
 * jour. Un seul appel (`admin_audit_recent`, 100 gestes au plus : la phrase de tête le dit, pas de
 * pagination). La vue (`?vue=`) filtre ce qui est déjà lu : aucun appel de plus que la page elle-même.
 */
export default async function AdminJournalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sb = await adminSupabase();
  const now = new Date();
  const view = readJournalView((await searchParams).vue);
  const rows = await loadJournal(sb);

  if (!rows) {
    return (
      <main className="adm adm-page-col">
        <AdminPageHead title="Journal" sub="Heures de Zurich." />
        <AdminState kind="failed" lead>
          {notRead("Le journal", "lu")} Rien n’est perdu : chaque geste reste inscrit en base.
        </AdminState>
      </main>
    );
  }

  const shown = filterJournal(rows, view);
  const days = journalDays(shown, now);

  return (
    <main className="adm adm-page-col">
      <AdminPageHead title="Journal" sub="Heures de Zurich." />

      <p className="adm-reading" role="status">
        {journalReading(rows.length, shown.length, view)}
      </p>

      {rows.length > 0 ? (
        <nav className="acc-views jr-views" aria-label="Familles de gestes">
          {journalViews(rows).map((v) => (
            <Link key={v.key} href={journalHref(v.key)} className="acc-view" aria-current={v.key === view ? "true" : undefined} scroll={false}>
              {v.label} <span className="acc-view-n">{v.count}</span>
            </Link>
          ))}
        </nav>
      ) : null}

      {days.map((day) => (
        <section key={day.day} className="adm-am-sect jr-day" aria-labelledby={`jr-${day.day}`}>
          <div className="adm-am-head">
            <h2 id={`jr-${day.day}`}>{day.label}</h2>
            <span>
              {day.lines.length} {day.lines.length > 1 ? "gestes" : "geste"}
            </span>
          </div>
          <ol className="jr-lines">
            {day.lines.map((line) => (
              <li key={line.key}>
                <time dateTime={line.at} title={line.full}>
                  {line.time}
                </time>
                <span className="jr-what">{line.text}</span>
                {line.target?.href ? (
                  <Link href={line.target.href} className="jr-who">
                    {line.target.label}
                  </Link>
                ) : line.target ? (
                  <span className="jr-who adm-quiet">{line.target.label}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </main>
  );
}
