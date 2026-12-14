import { spendCapUsd, unreadOf } from "@/lib/admin/admin-core";
import { aiSpend, aiUsage, atCap, costliest, failures, readAiDetail, readSpend } from "@/lib/admin/ai-cost";
import { adminSupabase, loadAiTab } from "@/lib/admin/server";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { UnreadNote } from "@/components/admin/block-state";
import { CapList, CostliestTable, FailuresTable, SpendFigure, UsageTable } from "@/components/admin/ai-sections";
import { FoldedJobs } from "@/components/admin/jobs-fold";

export const dynamic = "force-dynamic";

/**
 * IA : la dépense du mois face au plafond du service et sa projection, le coût par usage, les comptes
 * qui coûtent le plus (et ceux en perte), les comptes au plafond, les échecs du mois, puis les travaux
 * à reprendre. Trois appels en parallèle (vue d'ensemble, détail du mois, travaux) ; chaque section dit
 * l'état de la lecture dont elle dépend, les autres s'affichent.
 */
export default async function AdminAiPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { overview, detail: rawDetail, jobs } = await loadAiTab(sb);
  const read = overview.kind === "read";
  const spend = read ? aiSpend(readSpend(overview.value), spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now) : null;
  const detail = rawDetail.kind === "read" ? readAiDetail(rawDetail.value) : null;
  /** Le détail du mois n'est pas là : la lecture a raté, ou cette base ne l'a pas encore. */
  const unread = unreadOf(rawDetail);
  const noOverview = unreadOf(overview);
  const usage = detail ? aiUsage(detail.byKind) : null;
  const capped = detail ? atCap(detail.atCap) : null;
  // Sans le détail du mois : les échecs des 14 derniers jours, lus dans la vue d'ensemble, dits comme tels.
  const health = read ? (overview.value as { health?: { jobs_failed_by_kind?: unknown } } | null)?.health : undefined;
  const failed = detail ? failures(detail.failedByKind) : read ? failures(health?.jobs_failed_by_kind) : null;
  const failedCaption = detail ? "ce mois-ci" : "sur 14 jours";

  return (
    <main className="adm">
      <AdminPageHead title="IA" sub="Montants en euros ; le coût réel, en dollars, au survol." />

      <section className="adm-am-sect" aria-labelledby="adm-ai-figures">
        <div className="adm-am-head">
          <h2 id="adm-ai-figures">Les chiffres</h2>
          <span>depuis le 1er, tous comptes</span>
        </div>
        <SpendFigure spend={spend} failures={detail && failed ? failed.total : null} capped={capped ? capped.length : null} unread={unread} noSpend={noOverview} />
      </section>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="adm-ai-usage">
          <div className="adm-am-head">
            <h2 id="adm-ai-usage">Par usage</h2>
            <span>depuis le 1er du mois</span>
          </div>
          {usage ? <UsageTable rows={usage} /> : <UnreadNote state={unread} what="Le coût par usage" participle="lu" />}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-ai-costly">
          <div className="adm-am-head">
            <h2 id="adm-ai-costly">Les plus coûteux</h2>
            <span>coût d’IA face au revenu du compte</span>
          </div>
          {read ? (
            <CostliestTable rows={costliest(overview.value)} />
          ) : (
            <UnreadNote state={noOverview} what="Le coût par compte" participle="lu" />
          )}
        </section>
      </div>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="adm-ai-cap">
          <div className="adm-am-head">
            <h2 id="adm-ai-cap">Au plafond</h2>
            <span>plafond de chaque compte, ce mois-ci</span>
          </div>
          {capped ? <CapList rows={capped} /> : <UnreadNote state={unread} what="Les comptes au plafond" participle="lus" />}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-ai-failed">
          <div className="adm-am-head">
            <h2 id="adm-ai-failed">Échecs</h2>
            <span>{failedCaption}, par cause</span>
          </div>
          {failed ? (
            <FailuresTable rows={failed.rows} total={failed.total} caption={failedCaption} />
          ) : (
            <UnreadNote state={noOverview === "failed" ? "failed" : unread} what="Les échecs" participle="lus" />
          )}
        </section>
      </div>

      <section className="adm-sect" aria-labelledby="adm-jobs">
        <div className="adm-sect-head">
          <h2 id="adm-jobs">Travaux à reprendre</h2>
          <p>En échec depuis 14 jours ou bloqués, tous comptes.</p>
        </div>
        {jobs.kind === "read" ? (
          <FoldedJobs jobs={jobs.value} now={now.toISOString()} />
        ) : (
          <UnreadNote state={unreadOf(jobs)} what="Les travaux à reprendre" participle="lus" />
        )}
        {/* Rejouer en nombre n'a plus de bouton ici : le geste vit dans la palette, et la page le dit quand il y a de quoi rejouer. */}
        {jobs.kind !== "read" || jobs.value.length === 0 ? null : (
          <p className="adm-hint">
            Pour rejouer tous les échecs d’un coup, ouvre la palette (<kbd>⌘K</kbd>, ou <kbd>Ctrl K</kbd>) et choisis « Rejouer les échecs ».
          </p>
        )}
      </section>
    </main>
  );
}
