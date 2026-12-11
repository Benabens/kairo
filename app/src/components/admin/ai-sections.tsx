import Link from "next/link";
import { eur, usd, usdToEurCents } from "@/lib/admin/admin-core";
import type { AiSpend, CapRow, CostlyRow, UsageRow } from "@/lib/admin/ai-cost";
import { ADMIN_HREF } from "@/lib/admin/morning";

/** Euros à partir de dollars, au centime ; le dollar au survol. */
function Eur({ usdAmount }: { usdAmount: number }) {
  return <span title={usd(usdAmount)}>{eur(usdToEurCents(usdAmount))}</span>;
}

/** Un coût moyen souvent inférieur au centime : trois décimales quand il le faut. */
const FINE = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 3, maximumFractionDigits: 3 });
function EurFine({ usdAmount }: { usdAmount: number }) {
  const cents = usdToEurCents(usdAmount);
  // Au millième d'euro : la même conversion, sur un montant mille fois plus grand.
  return <span title={usd(usdAmount)}>{cents >= 10 ? eur(cents) : FINE.format(usdToEurCents(usdAmount * 1000) / 100_000)}</span>;
}

function Account({ id, email }: { id: string; email: string | null }) {
  return email ? (
    <Link href={`${ADMIN_HREF.comptes}/${id}`} className="adm-acc">
      {email}
    </Link>
  ) : (
    <span className="adm-quiet">Compte supprimé</span>
  );
}

/** IA ce mois-ci face au plafond global, et la projection ; le dollar au survol. */
export function SpendFigure({ spend, failures, capped }: { spend: AiSpend; failures: number | null; capped: number | null }) {
  const used = spend.capUsd > 0 ? Math.min(1, spend.spentUsd / spend.capUsd) : 0;
  return (
    <dl className="adm-nums adm-nums-3">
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
        <dd className="adm-num-sub">{spend.projection}</dd>
        <dd className="sr-only">{spend.usdTitle}</dd>
      </div>
      <div className={failures ? "is-warn" : undefined}>
        <dt>Échecs du mois</dt>
        <dd className="adm-num">{failures ?? "—"}</dd>
        <dd className="adm-num-sub">{failures === null ? "pas encore lisible en base" : "travaux d’IA en échec depuis le 1er"}</dd>
      </div>
      <div className={capped ? "is-warn" : undefined}>
        <dt>Au plafond</dt>
        <dd className="adm-num">{capped ?? "—"}</dd>
        <dd className="adm-num-sub">{capped === null ? "pas encore lisible en base" : "comptes à 80 % ou plus de leur plafond"}</dd>
      </div>
    </dl>
  );
}

export function UsageTable({ rows }: { rows: UsageRow[] }) {
  if (rows.length === 0) return <p className="adm-quiet">Aucun appel d’IA ce mois-ci.</p>;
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
  if (rows.length === 0) return <p className="adm-quiet">Aucun compte n’a coûté d’IA ce mois-ci.</p>;
  return (
    <div className="stats-scroll" tabIndex={0} role="region" aria-label="Les comptes les plus coûteux">
      <table className="stats adm-table">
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
                <Account id={r.userId} email={r.email} />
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
  if (rows.length === 0) return <p className="adm-quiet">Aucun compte à 80 % de son plafond ou plus.</p>;
  return (
    <ul className="adm-rows">
      {rows.map((r) => (
        <li key={r.userId}>
          <Account id={r.userId} email={r.email} />
          <span className="adm-rows-fact">
            <span title={`${usd(r.costUsd)} sur ${usd(r.capUsd)}`}>
              {eur(usdToEurCents(r.costUsd))} sur {eur(usdToEurCents(r.capUsd))}
            </span>{" "}
            <span className={`health-mark is-${r.state === "cap" ? "fail" : "warn"}`}>
              {r.state === "cap" ? "au plafond" : `${Math.floor(r.share * 100)} %`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function FailuresTable({ rows, total, caption }: { rows: { label: string; count: number }[]; total: number; caption: string }) {
  if (rows.length === 0) return <p className="adm-quiet">Aucun échec {caption}.</p>;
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
