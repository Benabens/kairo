"use client";

import { useState, useTransition } from "react";
import { eur } from "@/lib/admin/admin-core";
import { PAYMENTS_SINCE } from "@/lib/admin/money";
import { loadPaymentsAction, type PaymentsResult } from "@/app/admin/argent/actions";
import { AdminState } from "./block-state";

const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
/** « 1er octobre 2026 » : le jour d'ouverture des paiements, tiré de la même constante que la requête. */
const SINCE = new Date(`${PAYMENTS_SINCE}T00:00:00Z`);
const SINCE_DAY = `${SINCE.getUTCDate() === 1 ? "1er" : SINCE.getUTCDate()} ${new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(SINCE)}`;
const SINCE_YEAR = SINCE.getUTCFullYear();
const monthLabel = (m: string): string => {
  const s = MONTH.format(new Date(`${m}-01T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** « Détail des paiements » : lu chez Stripe à la première ouverture du pli, jamais au chargement. */
export function PaymentsDetail() {
  const [result, setResult] = useState<PaymentsResult | null>(null);
  const [pending, start] = useTransition();

  const load = () =>
    start(async () => {
      setResult(await loadPaymentsAction());
    });

  return (
    <details
      className="adm-fold"
      onToggle={(e) => {
        if (e.currentTarget.open && !result && !pending) load();
      }}
    >
      <summary>Détail des paiements</summary>
      <div className="adm-fold-body" aria-live="polite" aria-busy={pending}>
        {pending ? <p className="adm-quiet">Lecture chez Stripe…</p> : null}
        {!pending && result?.state === "absent" ? (
          <AdminState kind="missing">Stripe n’est pas branché ici : aucun paiement à lire.</AdminState>
        ) : null}
        {!pending && result?.state === "error" ? (
          <p>
            {result.message}{" "}
            <button type="button" className="adm-moves-btn" onClick={load}>
              Réessayer
            </button>
          </p>
        ) : null}
        {!pending && result?.state === "ok" ? (
          result.months.length === 0 ? (
            <AdminState kind="empty">
              Aucun paiement encaissé depuis l’ouverture des paiements ({SINCE_DAY} {SINCE_YEAR}).
            </AdminState>
          ) : (
            <div className="stats-scroll" tabIndex={0} role="region" aria-label="Paiements par mois">
              <table className="stats adm-table adm-mini">
                <thead>
                  <tr>
                    <th scope="col">Mois</th>
                    <th scope="col" className="num">
                      Paiements
                    </th>
                    <th scope="col" className="num">
                      Encaissé
                    </th>
                    <th scope="col" className="num">
                      Remboursé
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{monthLabel(m.month)}</th>
                      <td className="num">{m.payments}</td>
                      <td className="num">{eur(m.paidCents)}</td>
                      <td className="num">{m.refundedCents ? eur(m.refundedCents) : <span className="adm-quiet">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Depuis le {SINCE_DAY}</th>
                    <td className="num">{result.total.payments}</td>
                    <td className="num">{eur(result.total.paidCents)}</td>
                    <td className="num">{result.total.refundedCents ? eur(result.total.refundedCents) : "—"}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : null}
      </div>
    </details>
  );
}
