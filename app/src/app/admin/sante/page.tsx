import { baseMargin, foldJobs, healthReading, queueTone, SENTRY_ISSUES_URL } from "@/lib/admin/health";
import { adminSupabase, loadHealth } from "@/lib/admin/server";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { FailureGroups, SwitchList } from "@/components/admin/health-actions";
import { BlockedList, DeletionsList, MarginBlock, QueueFigures, TasksTable } from "@/components/admin/health-sections";
import { JobsTable } from "@/components/admin/jobs-table";
import "@/styles/admin-sante.css";

export const dynamic = "force-dynamic";

/**
 * Santé : les tâches planifiées (relevées par la sentinelle et la base, jamais chez Railway), la file
 * de l'IA et ses échecs par cause, la marge de la base, les interrupteurs, puis le support (suppressions,
 * comptes suspendus) et le lien vers Sentry. Deux appels en parallèle (`loadHealth`).
 */
export default async function AdminHealthPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { health, jobs } = await loadHealth(sb);
  const reading = healthReading(health, now);
  const fold = foldJobs(jobs);
  const tone = health.queue ? queueTone(health.queue, now) : "ok";

  return (
    <main className="adm hs">
      <AdminHeader title="Santé" current="sante" sub="Heures de Zurich." />

      <p className={`adm-reading hs-reading is-${reading.tone}`} role="status">
        {reading.text}
      </p>

      <section className="adm-am-sect" aria-labelledby="hs-tasks">
        <div className="adm-am-head">
          <h2 id="hs-tasks">Tâches du jour</h2>
          <span>relevées par la base et le contrôle horaire</span>
        </div>
        <TasksTable tasks={health.tasks} now={now} />
        {health.sentinelCut ? (
          <p className="adm-quiet hs-note">
            Le contrôle horaire a vu plus de retards que sa phrase n’en nomme : chaque tâche est jugée sur son dernier passage
            mesuré, celles qu’il ne mesure pas restent « Non vérifiée ».
          </p>
        ) : null}
      </section>

      <section className="adm-am-sect" aria-labelledby="hs-queue">
        <div className="adm-am-head">
          <h2 id="hs-queue">Travaux en attente</h2>
          <span>IA, tous comptes</span>
        </div>
        <QueueFigures queue={health.queue} failed={health.failed.total} tone={tone} now={now} />
        <h3 className="adm-h3 hs-h3">Échecs par cause</h3>
        <FailureGroups rows={health.failed.rows} total={health.failed.total} replayable={health.complete} />
      </section>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="hs-margin">
          <div className="adm-am-head">
            <h2 id="hs-margin">Marge de la base</h2>
            <span>quota mensuel de Supabase</span>
          </div>
          <MarginBlock margin={baseMargin(health.quota, now)} now={now} />
        </section>

        <section className="adm-am-sect" aria-labelledby="hs-switches">
          <div className="adm-am-head">
            <h2 id="hs-switches">Interrupteurs</h2>
            <span>effet en une minute au plus</span>
          </div>
          {health.switches ? (
            <SwitchList switches={health.switches} now={now.toISOString()} writable={health.complete} />
          ) : (
            <p className="adm-quiet hs-note">Les interrupteurs ne sont pas encore lisibles ici.</p>
          )}
        </section>
      </div>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="hs-deletions">
          <div className="adm-am-head">
            <h2 id="hs-deletions">Suppressions de compte</h2>
            <span>en cours ou arrêtées</span>
          </div>
          <DeletionsList list={health.support?.deletions ?? null} now={now} />
        </section>

        <section className="adm-am-sect" aria-labelledby="hs-blocked">
          <div className="adm-am-head">
            <h2 id="hs-blocked">Comptes suspendus</h2>
            <span>et leur raison</span>
          </div>
          <BlockedList list={health.support?.blocked ?? null} now={now} />
        </section>
      </div>

      <section className="adm-am-sect" aria-labelledby="hs-errors">
        <div className="adm-am-head">
          <h2 id="hs-errors">Erreurs</h2>
          <span>app, MCP et contrôle horaire</span>
        </div>
        <p className="hs-note">
          Les plantages et leurs traces sont dans Sentry.{" "}
          <a className="hs-out" href={SENTRY_ISSUES_URL} target="_blank" rel="noopener noreferrer">
            Ouvrir Sentry <span aria-hidden="true">↗</span>
            <span className="sr-only"> (nouvel onglet)</span>
          </a>
        </p>
      </section>

      <section className="adm-sect" aria-labelledby="hs-jobs">
        <div className="adm-sect-head">
          <h2 id="hs-jobs">Le détail des travaux</h2>
          <p>En échec depuis 14 jours ou bloqués, un par un.</p>
        </div>
        {jobs.length === 0 ? (
          <p className="block-empty">Aucun travail en échec ni bloqué sur les 14 derniers jours.</p>
        ) : (
          <>
            {/* Un seul des deux est affiché (admin-sante.css) : la table entière, ou au téléphone les premiers puis un pli. */}
            <div className={fold.rest.length ? "hs-jobs-wide" : undefined}>
              <JobsTable jobs={jobs} now={now.toISOString()} showAccount />
            </div>
            {fold.rest.length ? (
              <div className="hs-jobs-narrow">
                <JobsTable jobs={fold.first} now={now.toISOString()} showAccount label="Premiers travaux" />
                <details className="adm-fold hs-jobs-fold">
                  <summary>{fold.label}</summary>
                  <JobsTable jobs={fold.rest} now={now.toISOString()} showAccount label="Autres travaux" />
                </details>
              </div>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
