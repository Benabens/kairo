import { cellNote, eur, usd, usdToEurCents, type Unread } from "@/lib/admin/admin-core";
import type { AiSpend, CapRow, CostlyRow, UsageRow } from "@/lib/admin/ai-cost";
import { AccountLink } from "./account-link";
import { AdminState } from "./block-state";

/** Euros à partir de dollars, au centime ; le dollar au survol. */
function Eur({ usdAmount }: { usdAmount: number }) {
  return <span title={usd(usdAmount)}>{eur(usdToEurCents(usdAmount))}</span>;
}

/** Un coût par appel souvent inférieur au centime : toujours au millième, pour aligner la colonne. */
const FINE = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 3, maximumFractionDigits: 3 });
function EurFine({ usdAmount }: { usdAmount: number }) {
  // Au millième d'euro : la même conversion, sur un montant mille fois plus grand.
  return <span title={usd(usdAmount)}>{FINE.format(usdToEurCents(usdAmount * 1000) / 100_000)}</span>;
}

/**
 * IA ce mois-ci face au plafond global, et la projection ; le dollar au survol. Une case dont la lecture
 * manque garde sa place et son tiret, jamais un zéro : la dépense vient de la vue d'ensemble (`spend` nul
 * quand elle n'a pas pu être lue), les deux autres du détail du mois (`unread` dit pourquoi il manque).
 */
export function SpendFigure({
  spend,
  failures,
  capped,
  unread,
  noSpend,
}: {
  spend: AiSpend | null;
  failures: number | null;
  capped: number | null;
  unread: Unread;
  /** Pourquoi la dépense manque, quand elle manque (la vue d'ensemble, lue à part du détail). */
  noSpend: Unread;
}) {
  const used = spend && spend.capUsd > 0 ? Math.min(1, spend.spentUsd / spend.capUsd) : 0;
  return (
    <dl className="adm-nums adm-nums-3">
      {spend ? (
        <div className={spend.tone === "ok" ? undefined : `is-${spend.tone}`}>
          <dt>
            <span className="adm-def" title="Coût de tous les appels d’IA depuis le 1er du mois, tous comptes, face au plafond du service.">
              IA ce mois-ci
            </span>
          </dt>
          <dd className="adm-num" title={spend.usdTitle}>
            {spend.value}
            <span className="adm-num-of"> {spend.of}</span>
          </dd>
          <dd className={`adm-meter is-${spend.tone}`} aria-hidden="true">
            <span style={{ inlineSize: `${Math.round(used * 100)}%` }} />
          </dd>
          <dd className="adm-num-sub" title={spend.projectionTitle}>
            {spend.projection}
          </dd>
          <dd className="sr-only">
            {spend.usdTitle} ; {spend.projectionTitle}
          </dd>
        </div>
      ) : (
        <div data-state={noSpend}>
          <dt>IA ce mois-ci</dt>
          <dd className="adm-num">—</dd>
          <dd className="adm-num-sub">{cellNote(noSpend)}</dd>
        </div>
      )}
      <div className={failures ? "is-warn" : undefined} data-state={failures === null ? unread : undefined}>
        <dt>Échecs du mois</dt>
        <dd className="adm-num">{failures ?? "—"}</dd>
        <dd className="adm-num-sub">{failures === null ? cellNote(unread) : "travaux d’IA en échec depuis le 1er"}</dd>
      </div>
      <div className={capped ? "is-warn" : undefined} data-state={capped === null ? unread : undefined}>
        <dt>Au plafond</dt>
        <dd className="adm-num">{capped ?? "—"}</dd>
        <dd className="adm-num-sub">{capped === null ? cellNote(unread) : "comptes à 80 % ou plus de leur plafond"}</dd>
      </div>
    </dl>
  );
}

export function UsageTable({ rows }: { rows: UsageRow[] }) {
  if (rows.length === 0) return <AdminState kind="empty">Aucun appel d’IA ce mois-ci.</AdminState>;
  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label="Coût de l’IA par usage">
      <table className="stats adm-table">
        <thead>
          <tr>
            <th scope="col">Usage</th>
            <th scope="col" className="num">
              Appels
            </th>
            <th scope="col" className="num">
              Coût
            </th>
            <th scope="col" className="num">
              Par appel
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td className="num">{new Intl.NumberFormat("fr-FR").format(r.calls)}</td>
              <td className="num">
                <Eur usdAmount={r.costUsd} />
              </td>
              <td className="num">{r.avgUsd === null ? <span className="adm-quiet">—</span> : <EurFine usdAmount={r.avgUsd} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const signed = (cents: number): string => `${cents < 0 ? "−" : "+"}${eur(Math.abs(cents))}`;

export function CostliestTable({ rows }: { rows: CostlyRow[] }) {
  if (rows.length === 0) return <AdminState kind="empty">Aucun compte n’a coûté d’IA ce mois-ci.</AdminState>;
  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label="Les comptes les plus coûteux">
      <table className="stats adm-table adm-costly">
        <thead>
          <tr>
            <th scope="col">Compte</th>
            <th scope="col" className="num">
              Coût d’IA
            </th>
            <th scope="col" className="num">
              Revenu
            </th>
            <th scope="col" className="num">
              Marge
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId}>
              <th scope="row">
                <AccountLink id={r.userId} email={r.email} />
              </th>
              <td className="num">
                <Eur usdAmount={r.costUsd} />
              </td>
              <td className="num">{r.revenueCents > 0 ? eur(r.revenueCents) : <span className="adm-quiet">ne paie pas</span>}</td>
              <td className="num">
                {r.state === "free" ? (
                  <span className="adm-quiet">—</span>
                ) : r.state === "loss" ? (
                  <span className="adm-loss">
                    {signed(r.marginCents)} <span className="health-mark is-fail">en perte</span>
                  </span>
                ) : (
                  signed(r.marginCents)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CapList({ rows }: { rows: CapRow[] }) {
  if (rows.length === 0) return <AdminState kind="empty">Aucun compte à 80 % de son plafond ou plus.</AdminState>;
  return (
    <ul className="adm-rows">
      {rows.map((r) => (
        <li key={r.userId}>
          <AccountLink id={r.userId} email={r.email} />
          <span className="adm-rows-fact">
            <span title={`${usd(r.costUsd)} sur ${usd(r.capUsd)}`}>
              {eur(usdToEurCents(r.costUsd))} sur {eur(usdToEurCents(r.capUsd))}
            </span>{" "}
            <span className={`health-mark is-${r.state === "cap" ? "fail" : "warn"}`}>
              {r.state === "cap" ? "au plafond" : `${Math.floor(r.share * 100)}\u202f%`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FailuresTable({ rows, total, caption }: { rows: { label: string; count: number }[]; total: number; caption: string }) {
  if (rows.length === 0) return <AdminState kind="empty">Aucun échec {caption}.</AdminState>;
  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label={`Échecs ${caption}, par cause`}>
      <table className="stats adm-table adm-mini">
        <thead>
          <tr>
            <th scope="col">Cause</th>
            <th scope="col" className="num">
              Travaux
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td className="num">{r.count}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Au total</th>
            <td className="num">{total}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
