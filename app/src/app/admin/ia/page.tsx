import { spendCapUsd } from "@/lib/admin/admin-core";
import { aiSpend, aiUsage, atCap, costliest, failures, readAiDetail, readSpend } from "@/lib/admin/ai-cost";
import { adminSupabase, loadAiTab } from "@/lib/admin/server";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { CapList, CostliestTable, FailuresTable, SpendFigure, UsageTable } from "@/components/admin/ai-sections";
import { JobsTable } from "@/components/admin/jobs-table";
import { NO_DETAIL } from "@/components/admin/money-lists";

export const dynamic = "force-dynamic";

/**
 * IA : la dépense du mois face au plafond du service et sa projection, le coût par usage, les comptes
 * qui coûtent le plus (et ceux en perte), les comptes au plafond, les échecs du mois, puis les travaux
 * à reprendre. Trois appels en parallèle (vue d'ensemble, détail du mois, travaux).
 */
export default async function AdminAiPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { overview, detail: rawDetail, jobs } = await loadAiTab(sb);
  const spend = aiSpend(readSpend(overview), spendCapUsd(process.env.KAIRO_SPEND_CAP_USD), now);
  const detail = readAiDetail(rawDetail);
  const usage = detail ? aiUsage(detail.byKind) : null;
  const capped = detail ? atCap(detail.atCap) : null;
  // Sans la 247 : les échecs des 14 derniers jours (245), dits comme tels.
  const health = (overview as { health?: { jobs_failed_by_kind?: unknown } } | null)?.health;
  const failed = failures(detail ? detail.failedByKind : health?.jobs_failed_by_kind);
  const failedCaption = detail ? "ce mois-ci" : "sur 14 jours";

  return (
    <main className="adm">
      <AdminHeader title="IA" current="ia" sub="Montants en euros ; le coût réel, en dollars, au survol." />

      <section className="adm-am-sect" aria-labelledby="adm-ai-figures">
        <div className="adm-am-head">
          <h2 id="adm-ai-figures">IA ce mois-ci</h2>
          <span>depuis le 1er, tous comptes</span>
        </div>
        <SpendFigure spend={spend} failures={detail ? failed.total : null} capped={capped ? capped.length : null} />
      </section>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="adm-ai-usage">
          <div className="adm-am-head">
            <h2 id="adm-ai-usage">Par usage</h2>
            <span>depuis le 1er du mois</span>
          </div>
          {usage ? <UsageTable rows={usage} /> : <p className="adm-quiet adm-money-note">{NO_DETAIL}</p>}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-ai-costly">
          <div className="adm-am-head">
            <h2 id="adm-ai-costly">Les plus coûteux</h2>
            <span>coût d’IA face au revenu du compte</span>
          </div>
          <CostliestTable rows={costliest(overview)} />
        </section>
      </div>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="adm-ai-cap">
          <div className="adm-am-head">
            <h2 id="adm-ai-cap">Au plafond</h2>
            <span>plafond de chaque compte, ce mois-ci</span>
          </div>
          {capped ? <CapList rows={capped} /> : <p className="adm-quiet adm-money-note">{NO_DETAIL}</p>}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-ai-failed">
          <div className="adm-am-head">
            <h2 id="adm-ai-failed">Échecs</h2>
            <span>{failedCaption}, par cause</span>
          </div>
          <FailuresTable rows={failed.rows} total={failed.total} caption={failedCaption} />
        </section>
      </div>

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
