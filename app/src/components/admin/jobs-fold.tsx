import { foldJobs } from "@/lib/admin/health";
import { AdminState } from "@/components/admin/block-state";
import { JobsTable, type JobView } from "@/components/admin/jobs-table";

/**
 * Le détail des travaux en échec ou bloqués, pour les onglets IA et Santé : la table entière, et au
 * téléphone les premiers puis un pli dont le libellé compte ce qu'il cache (`foldJobs`). Un seul des
 * deux est affiché (styles/admin-finition.css).
 */
export function FoldedJobs({ jobs, now }: { jobs: JobView[]; now: string }) {
  if (jobs.length === 0) return <AdminState kind="empty">Aucun travail en échec ni bloqué sur les 14 derniers jours.</AdminState>;
  const fold = foldJobs(jobs);
  return (
    <>
      <div className={fold.rest.length ? "adm-jobs-wide" : undefined}>
        <JobsTable jobs={jobs} now={now} showAccount />
      </div>
      {fold.rest.length ? (
        <div className="adm-jobs-narrow">
          <JobsTable jobs={fold.first} now={now} showAccount label="Premiers travaux" />
          <details className="adm-fold adm-jobs-fold">
            <summary>{fold.label}</summary>
            <JobsTable jobs={fold.rest} now={now} showAccount label="Autres travaux" />
          </details>
        </div>
      ) : null}
    </>
  );
}
