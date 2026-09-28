"use client";

/**
 * Réglages → « Abonnement » : plan, quotas du jour / du mois, passer Pro ou gérer.
 * Propriétaire : « Owner — abonnement Claude », jamais facturé, jamais de quota.
 * Sans clés Stripe : boutons grisés « bientôt ». Aucun appel Stripe côté client :
 * les routes /api/billing/* renvoient une URL vers laquelle on navigue.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchBillingSummary, type BillingSummary } from "@/lib/data-actions";
import { PRICES } from "@/lib/plans";
import { LegalFooter } from "@/components/legal/legal-footer";

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-CH", { day: "numeric", month: "long", year: "numeric" });
}

async function go(path: string, body?: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !json.url) throw new Error(json.error ?? `Erreur ${res.status}`);
  window.location.assign(json.url);
}

export function SubscriptionSection() {
  const [s, setS] = useState<BillingSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setFailed(false);
    void fetchBillingSummary().then(setS).catch(() => setFailed(true));
  };
  useEffect(load, []);

  // Illisible : le dire, avec un chemin de récupération (la section ne disparaît plus en silence).
  if (failed) {
    return (
      <section className="set-sect" aria-labelledby="sub-title">
        <h2 id="sub-title">Abonnement</h2>
        <p className="login-msg error" role="alert">
          Abonnement illisible pour l&apos;instant.{" "}
          <button type="button" className="tlink-btn" onClick={load}>Réessayer</button>
        </p>
      </section>
    );
  }
  // Chargement : un squelette à la place du vide.
  if (!s) {
    return (
      <section className="set-sect" aria-labelledby="sub-title" aria-busy="true">
        <h2 id="sub-title">Abonnement</h2>
        <p className="sr-only" role="status">Chargement de l&apos;abonnement…</p>
        <div className="sk sk-line" aria-hidden="true" style={{ width: "40%", height: 14 }} />
      </section>
    );
  }
  if (!s.configured) return null;

  const act = (path: string, body?: unknown) => async () => {
    setBusy(true);
    try {
      await go(path, body);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Paiement indisponible");
      setBusy(false);
    }
  };

  return (
    <section className="set-sect" aria-labelledby="sub-title">
      <h2 id="sub-title">Abonnement</h2>
      {s.owner ? (
        <div className="set-field">
          <div className="lab"><b>Plan</b><span>Ton usage passe par ton abonnement Claude (backend local), jamais par l&apos;API payante.</span></div>
          <p className="set-static">Propriétaire — abonnement Claude <span className="dim">· aucun quota, aucune facturation</span></p>
        </div>
      ) : (
        <>
          <div className="set-field">
            <div className="lab"><b>Plan</b><span>Free : 10 offres notées, 5 échéances par jour, 3 dossiers par mois. Pro : 100 / 50 / 30.</span></div>
            <p className="set-static">
              <b>{s.plan === "pro" ? "Pro" : "Free"}</b>
              {s.status === "trialing" && s.trialEnd ? <span className="dim">· essai jusqu&apos;au {fmtDate(s.trialEnd)}</span> : null}
              {s.status === "active" && s.currentPeriodEnd ? <span className="dim">· renouvellement le {fmtDate(s.currentPeriodEnd)}</span> : null}
              {s.status === "past_due" ? <span className="dim">· paiement en attente</span> : null}
            </p>
          </div>
          {s.quota ? (
            <div className="set-field">
              <div className="lab"><b>Quotas</b><span>Consommé aujourd&apos;hui / ce mois-ci. La notation par l&apos;IA s&apos;arrête au plafond ; le reste de Kairo continue.</span></div>
              <p className="set-static sub-quotas">
                <span>{s.quota.usage.scoresToday} / {s.quota.limits.llm_scores_per_day} offres notées <span className="dim">aujourd&apos;hui</span></span>
                <span>{s.quota.usage.deadlinesToday} / {s.quota.limits.deadline_extractions_per_day} échéances <span className="dim">aujourd&apos;hui</span></span>
                <span>{s.quota.usage.dossiersMonth} / {s.quota.limits.apply_dossiers_per_month} dossiers <span className="dim">ce mois-ci</span></span>
                <span>{s.quota.usage.spendMonthUsd.toFixed(2)} $ / {s.quota.capUsd.toFixed(0)} $ <span className="dim">plafond API</span></span>
              </p>
            </div>
          ) : null}
          {s.quota?.capReached || s.quota?.exhausted.length ? (
            <p className="login-msg error" role="status">
              Quota atteint — notation par les règles seules jusqu&apos;à demain (quotas du jour) ou jusqu&apos;au mois prochain (plafond API).
              {s.plan === "free" ? " Passe en Pro pour 10× plus." : ""}
            </p>
          ) : null}
          <div className="set-field">
            <div className="lab"><b>{s.plan === "pro" ? "Gérer" : "Passer en Pro"}</b><span>{PRICES.monthlyEur} €/mois ou {PRICES.yearlyEur} €/an, essai {PRICES.trialDays} jours, carte demandée. Paiement Stripe.</span></div>
            <p className="set-static">
              {s.plan === "pro" || s.hasCustomer ? (
                <button className="btn btn-ghost" disabled={!s.stripeEnabled || busy} onClick={act("/api/billing/portal")} title={s.stripeEnabled ? "" : "bientôt"}>
                  {s.stripeEnabled ? "Gérer l'abonnement" : "Gérer — bientôt"}
                </button>
              ) : (
                <>
                  <button className="btn btn-primary" disabled={!s.stripeEnabled || busy} onClick={act("/api/billing/checkout", { interval: "monthly" })} title={s.stripeEnabled ? "" : "bientôt"}>
                    {s.stripeEnabled ? `Pro mensuel · ${PRICES.monthlyEur} €` : "Pro — bientôt"}
                  </button>
                  <button className="btn btn-ghost" disabled={!s.stripeEnabled || busy} onClick={act("/api/billing/checkout", { interval: "yearly" })}>
                    Pro annuel · {PRICES.yearlyEur} €
                  </button>
                </>
              )}
            </p>
          </div>
          <LegalFooter className="set-legal" />
        </>
      )}
    </section>
  );
}
