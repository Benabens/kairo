/**
 * « Parcours des inscrits » (onglet Argent, lot 5) : les six marches sur 12 semaines, en nombres et en
 * barres fines (une seule série : pas de légende, la marche nomme la barre, le nombre est écrit à côté),
 * puis le détail semaine par semaine dans un pli (la vue en tableau). Rendu serveur, aucun appel de plus :
 * `admin_overview().funnel`. Règles : `lib/admin/funnel.ts`.
 */
import { notYet } from "@/lib/admin/admin-core";
import { funnelAside, funnelSteps, funnelWeeks, FUNNEL_STEPS, type Funnel } from "@/lib/admin/funnel";
import { AdminState } from "./block-state";

/** « aucun n’a résilié », « 1 a résilié », « 2 ont résilié ». */
const counted = (n: number, none: string, one: string, many: string): string => (n === 0 ? none : `${n} ${n > 1 ? many : one}`);

export function FunnelSection({ funnel, now }: { funnel: Funnel | null; now: Date }) {
  if (!funnel) return <AdminState kind="missing">{notYet("Le parcours des inscrits", "lu")}</AdminState>;
  const steps = funnelSteps(funnel);
  if (steps[0].count === 0) return <AdminState kind="empty">Aucune inscription sur les 12 dernières semaines.</AdminState>;
  const aside = funnelAside(funnel);
  const weeks = funnelWeeks(funnel, now);

  return (
    <>
      <ol className="adm-funnel">
        {steps.map((s) => (
          <li key={s.key}>
            <span className="adm-funnel-step">
              <span className="adm-def" title={s.hint}>
                {s.label}
              </span>
              <span className="sr-only">. {s.hint}</span>
            </span>
            <span className="adm-funnel-bar" aria-hidden="true">
              {s.count > 0 ? <span style={{ width: `${Math.min(100, Math.max(s.ratio * 100, 1))}%` }} /> : null}
            </span>
            <span className="adm-funnel-n">{s.count}</span>
            <span className="adm-funnel-share">{s.key === "signups" ? "" : s.share}</span>
          </li>
        ))}
      </ol>
      <p className="adm-quiet adm-money-note">
        Parmi ces inscrits, {counted(aside.payingNow, "aucun n’a l’accès payant", "a l’accès payant", "ont l’accès payant")} aujourd’hui
        (mois offerts compris) et {counted(aside.cancelled, "aucun n’a résilié", "a résilié", "ont résilié")}. Les parts se lisent sur les inscrits ; une semaine récente n’a pas fini son parcours.
      </p>

      <details className="adm-chart-table">
        <summary>Semaine par semaine</summary>
        <div className="stats-scroll adm-stack" tabIndex={0} role="region" aria-label="Parcours des inscrits, semaine par semaine">
          <table className="stats adm-table adm-mini adm-funnel-weeks">
            <thead>
              <tr>
                <th scope="col">Semaine du</th>
                {FUNNEL_STEPS.map((s) => (
                  <th key={s.key} scope="col" className="num">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week} className={w.recent ? "is-recent" : undefined}>
                  <th scope="row">
                    <time dateTime={w.week}>{w.label}</time>
                    {w.recent ? <span className="adm-funnel-recent"> récente</span> : null}
                  </th>
                  <td className="num" data-label={FUNNEL_STEPS[0].label}>
                    {w.signups}
                  </td>
                  {w.cells.map((c, i) => (
                    <td key={c.key} className="num" data-label={FUNNEL_STEPS[i + 1].label}>
                      {c.count}
                      {c.share ? <span className="adm-funnel-cell-share">{c.share}</span> : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
