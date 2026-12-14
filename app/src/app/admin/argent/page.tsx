import { notYet, unreadOf } from "@/lib/admin/admin-core";
import { readFunnel } from "@/lib/admin/funnel";
import { readOverview } from "@/lib/admin/morning";
import { groupMovements, moneyFigures, MOVEMENT_ROW_LABELS, MOVEMENTS, mrrSeries, readMoney, readMoneyDetail } from "@/lib/admin/money";
import { adminSupabase, loadMoneyTab } from "@/lib/admin/server";
import { AdminPageHead } from "@/components/admin/admin-page-head";
import { AdminState, UnreadNote } from "@/components/admin/block-state";
import { DETAIL, FailedList, GiftList, MoneyFigures, RenewalList, SourcesTable } from "@/components/admin/money-lists";
import { FunnelSection } from "@/components/admin/funnel-section";
import { MoneyMoves } from "@/components/admin/money-moves";
import { PaymentsDetail } from "@/components/admin/payments-detail";
import { RevenueChart } from "@/components/admin/revenue-chart";

export const dynamic = "force-dynamic";

const SUB = "Depuis la base, tenue à jour par Stripe à chaque paiement.";

/**
 * Argent : le revenu depuis la base (recopiée par le webhook Stripe, migration 245) et les noms
 * derrière les nombres (247), puis le parcours des inscrits (`kairo_funnel`, déjà dans la vue d'ensemble).
 * Deux appels en parallèle ; Stripe seulement à l'ouverture du détail. Chaque section dit son état : la
 * vue d'ensemble illisible n'efface pas les noms (lus à part), et inversement.
 */
export default async function AdminMoneyPage() {
  const sb = await adminSupabase();
  const now = new Date();
  const { overview, detail: rawDetail } = await loadMoneyTab(sb);
  const read = overview.kind === "read";
  const m = read ? readMoney(overview.value) : null;
  const detail = rawDetail.kind === "read" ? readMoneyDetail(rawDetail.value) : null;
  /** Les noms ne sont pas là : la lecture a raté, ou cette base ne les a pas encore. */
  const unread = unreadOf(rawDetail);
  /** Pareil pour la vue d'ensemble, d'où sortent les chiffres, la courbe et le parcours. */
  const noOverview = unreadOf(overview);

  // La vue d'ensemble est lue mais cette base n'a pas le revenu (avant la 245) : rien à montrer, dit une fois.
  if (read && !m) {
    return (
      <main className="adm">
        <AdminPageHead title="Argent" />
        <AdminState kind="missing" lead>
          {notYet("Le revenu", "lu")}
        </AdminState>
      </main>
    );
  }

  const moves = detail ? groupMovements(detail.movements) : null;

  return (
    <main className="adm">
      <AdminPageHead title="Argent" sub={SUB} />

      <section className="adm-am-sect" aria-labelledby="adm-money-figures">
        <div className="adm-am-head">
          <h2 id="adm-money-figures">Les chiffres</h2>
          <span>ce mois-ci, variation sur 30 jours</span>
        </div>
        {m && read ? (
          <MoneyFigures figures={moneyFigures(m, readOverview(overview.value).sinceMonthAgo)} />
        ) : (
          <UnreadNote state={noOverview} what="Les chiffres" participle="lus" />
        )}
      </section>

      <section className="adm-am-sect" aria-labelledby="adm-money-curve">
        <div className="adm-am-head">
          <h2 id="adm-money-curve">Revenu mensuel</h2>
          <span>90 derniers jours</span>
        </div>
        {m ? <RevenueChart points={mrrSeries(m.series, m.mrrCents, now)} /> : <UnreadNote state={noOverview} what="Le revenu mensuel" participle="lu" />}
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
              <UnreadNote state={unread} {...DETAIL} />
              {m ? (
                <ul className="adm-rows adm-rows-after">
                  {MOVEMENTS.map((k) => (
                    <li key={k}>
                      <span>{MOVEMENT_ROW_LABELS[k]}, ce mois-ci</span>
                      <span className="adm-rows-fact">{m.monthMoves[k]}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </section>

        <section className="adm-am-sect" aria-labelledby="adm-money-watch">
          <div className="adm-am-head">
            <h2 id="adm-money-watch">À surveiller</h2>
          </div>
          {/* Les noms manquent aux trois blocs à la fois : la section le dit une fois, chaque bloc garde son nombre. */}
          {detail ? null : <UnreadNote state={unread} {...DETAIL} />}
          <FailedList rows={detail?.paymentFailed ?? null} count={m?.paymentFailed ?? null} unread={unread} said={!detail} />
          <RenewalList rows={detail?.renewals ?? null} count={m?.renewals30d ?? null} unread={unread} said={!detail} />
          <GiftList rows={detail?.gifts ?? null} count={m?.gifted ?? null} unread={unread} said={!detail} />
        </section>
      </div>

      <section className="adm-am-sect" aria-labelledby="adm-money-sources">
        <div className="adm-am-head">
          <h2 id="adm-money-sources">D’où viennent les abonnés</h2>
          <span>première visite avant l’inscription</span>
        </div>
        {detail ? <SourcesTable rows={detail.sources} /> : <UnreadNote state={unread} {...DETAIL} />}
      </section>

      <section className="adm-am-sect" aria-labelledby="adm-money-funnel">
        <div className="adm-am-head">
          <h2 id="adm-money-funnel">Parcours des inscrits</h2>
          <span>12 dernières semaines, part des inscrits</span>
        </div>
        {read ? (
          <FunnelSection funnel={readFunnel((overview.value as { funnel?: unknown } | null)?.funnel)} now={now} />
        ) : (
          <UnreadNote state={noOverview} what="Le parcours des inscrits" participle="lu" />
        )}
      </section>

      <section className="adm-am-sect">
        <PaymentsDetail />
      </section>
    </main>
  );
}
