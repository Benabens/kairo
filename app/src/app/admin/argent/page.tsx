import { readFunnel } from "@/lib/admin/funnel";
import { readOverview } from "@/lib/admin/morning";
import { groupMovements, moneyFigures, MOVEMENT_ROW_LABELS, MOVEMENTS, mrrSeries, readMoney, readMoneyDetail } from "@/lib/admin/money";
import { adminSupabase, loadMoneyTab } from "@/lib/admin/server";
import { AdminHeader } from "@/components/admin/admin-tabs";
import { FailedList, GiftList, MoneyFigures, NO_DETAIL, RenewalList, SourcesTable } from "@/components/admin/money-lists";
import { FunnelSection } from "@/components/admin/funnel-section";
import { MoneyMoves } from "@/components/admin/money-moves";
import { PaymentsDetail } from "@/components/admin/payments-detail";
import { RevenueChart } from "@/components/admin/revenue-chart";

export const dynamic = "force-dynamic";

/**
 * Argent : le revenu depuis la base (recopiée par le webhook Stripe, migration 245) et les noms
 * derrière les nombres (247), puis le parcours des inscrits (`kairo_funnel`, déjà dans la vue d'ensemble).
 * Deux appels en parallèle ; Stripe seulement à l'ouverture du détail.
 */
export default async function AdminMoneyPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { overview, detail: rawDetail } = await loadMoneyTab(sb);
  const m = readMoney(overview);
  const detail = readMoneyDetail(rawDetail);

  if (!m) {
    return (
      <main className="adm">
        <AdminHeader title="Argent" current="argent" />
        <p className="block-empty">Le revenu n’est pas encore lisible en base : rien à montrer pour l’instant.</p>
      </main>
    );
  }

  const figures = moneyFigures(m, readOverview(overview).sinceMonthAgo);
  const series = mrrSeries(m.series, m.mrrCents, now);
  const moves = detail ? groupMovements(detail.movements) : null;

  return (
    <main className="adm">
      <AdminHeader title="Argent" current="argent" sub="Depuis la base, tenue à jour par Stripe à chaque paiement." />

      <section className="adm-am-sect" aria-labelledby="adm-money-figures">
        <div className="adm-am-head">
          <h2 id="adm-money-figures">Les chiffres</h2>
          <span>ce mois-ci, variation sur 30 jours</span>
        </div>
        <MoneyFigures figures={figures} />
      </section>

      <section className="adm-am-sect" aria-labelledby="adm-money-curve">
        <div className="adm-am-head">
          <h2 id="adm-money-curve">Revenu mensuel</h2>
          <span>90 derniers jours</span>
        </div>
        <RevenueChart points={series} />
      </section>

      <div className="adm-money-split">
        <section className="adm-am-sect" aria-labelledby="adm-money-moves">
          <div className="adm-am-head">
            <h2 id="adm-money-moves">Ce qui a changé</h2>
            <span>30 derniers jours</span>
          </div>
          {moves ? (
            <MoneyMoves groups={moves.groups} total={moves.total} />
          ) : (
            <>
              <p className="adm-quiet adm-money-note">{NO_DETAIL} Ce mois-ci :</p>
              <ul className="adm-rows">
                {MOVEMENTS.map((k) => (
                  <li key={k}>
                    <span>{MOVEMENT_ROW_LABELS[k]}</span>
                    <span className="adm-rows-fact">{m.monthMoves[k]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-money-watch">
          <div className="adm-am-head">
            <h2 id="adm-money-watch">À surveiller</h2>
          </div>
          <FailedList rows={detail?.paymentFailed ?? null} count={m.paymentFailed} />
          <RenewalList rows={detail?.renewals ?? null} count={m.renewals30d} />
          <GiftList rows={detail?.gifts ?? null} count={m.gifted} />
        </section>
      </div>

      <section className="adm-am-sect" aria-labelledby="adm-money-sources">
        <div className="adm-am-head">
          <h2 id="adm-money-sources">D’où viennent les abonnés</h2>
          <span>première visite avant l’inscription</span>
        </div>
        {detail ? <SourcesTable rows={detail.sources} /> : <p className="adm-quiet adm-money-note">{NO_DETAIL}</p>}
      </section>

      <section className="adm-am-sect" aria-labelledby="adm-money-funnel">
        <div className="adm-am-head">
          <h2 id="adm-money-funnel">Parcours des inscrits</h2>
          <span>12 dernières semaines, part des inscrits</span>
        </div>
        <FunnelSection funnel={readFunnel((overview as { funnel?: unknown } | null)?.funnel)} now={now} />
      </section>

      <section className="adm-am-sect">
        <PaymentsDetail />
      </section>
    </main>
  );
}
