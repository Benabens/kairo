import Link from "next/link";
import { ago, auditLabel } from "@/lib/admin/admin-core";
import { adminSupabase, loadAdminHome } from "@/lib/admin/server";
import { formatDateTime } from "@/lib/format";
import { AccountsTable } from "@/components/admin/accounts-table";
import { AdminHeader } from "@/components/admin/admin-tabs";

export const dynamic = "force-dynamic";

/** Comptes : le tableau et le journal de la v1, inchangés (refonte prévue dans un lot suivant). */
export default async function AdminAccountsPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const home = await loadAdminHome(sb, now);

  return (
    <main className="adm">
      <AdminHeader title="Comptes" current="comptes" sub={home.stripeNote ?? undefined} />

      <section className="adm-sect" aria-labelledby="adm-accounts">
        <div className="adm-sect-head">
          <h2 id="adm-accounts">Tous les comptes</h2>
          <p>Coût d’IA en dollars, revenu et marge en euros, sur le mois en cours.</p>
        </div>
        <AccountsTable accounts={home.accounts} now={now.toISOString()} />
      </section>

      <section className="adm-sect" aria-labelledby="adm-audit">
        <div className="adm-sect-head">
          <h2 id="adm-audit">Journal</h2>
          <p>Tes dernières actions sur les comptes.</p>
        </div>
        {home.audit.length === 0 ? (
          <p className="block-empty">Rien pour l’instant : chaque action sur un compte s’inscrit ici.</p>
        ) : (
          <ol className="adm-journal">
            {home.audit.map((a, i) => (
              <li key={`${a.at}-${i}`}>
                <time dateTime={a.at} title={formatDateTime(a.at)}>
                  {ago(a.at, now)}
                </time>
                <span>{auditLabel(a.action, a.detail ?? {})}</span>
                {a.target_user && a.email ? (
                  <Link href={`/admin/comptes/${a.target_user}`}>{a.email}</Link>
                ) : a.target_user ? (
                  <span className="adm-quiet">compte supprimé</span>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
