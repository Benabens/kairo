import { spendCapUsd } from "@/lib/admin/admin-core";
import { eurOfUsd, readOverview, spendState } from "@/lib/admin/morning";
import { adminSupabase, loadJobs, loadOverview } from "@/lib/admin/server";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { JobsTable } from "@/components/admin/jobs-table";

export const dynamic = "force-dynamic";

/** IA : la dépense du mois et les travaux en échec ou bloqués (contenu de la v1, refonte à venir). */
export default async function AdminAiPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const [overview, jobs] = await Promise.all([loadOverview(sb), loadJobs(sb)]);
  const spend = spendState(readOverview(overview), { capUsd: spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now });
  const used = Math.min(1, spend.spentUsd / spend.capUsd);
  const meter = spend.tone === "ok" ? "ok" : spend.tone;

  return (
    <main className="adm">
      <AdminHeader title="IA" current="ia" />
      <dl className="adm-figures">
        <div>
          <dt>Dépense du mois</dt>
          <dd className="adm-fig">{eurOfUsd(spend.spentUsd)}</dd>
          <dd className="adm-fig-sub">sur {eurOfUsd(spend.capUsd)} de plafond, tous comptes</dd>
          <dd className={`adm-meter is-${meter}`} aria-hidden="true">
            <span style={{ inlineSize: `${Math.round(used * 100)}%` }} />
          </dd>
        </div>
        <div>
          <dt>Fin du mois, à ce rythme</dt>
          <dd className="adm-fig">{eurOfUsd(spend.projectedUsd)}</dd>
          <dd className="adm-fig-sub">moyenne des 7 derniers jours prolongée</dd>
        </div>
      </dl>

      <section className="adm-sect" aria-labelledby="adm-jobs">
        <div className="adm-sect-head">
          <h2 id="adm-jobs">Travaux à reprendre</h2>
          <p>En échec depuis 14 jours ou bloqués, tous comptes.</p>
        </div>
        {jobs.length === 0 ? (
          <p className="block-empty">Aucun travail en échec ni bloqué sur les 14 derniers jours.</p>
        ) : (
          <JobsTable jobs={jobs} now={now.toISOString()} showAccount />
        )}
      </section>
    </main>
  );
}
