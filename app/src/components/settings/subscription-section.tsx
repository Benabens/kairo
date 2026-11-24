"use client";

/**
 * Réglages → « Abonnement » : Kairo Pro (la seule offre), quotas du jour / du mois, gérer
 * l'abonnement ou s'abonner (la page /abonnement fait le choix et le paiement), exporter ses
 * données. Propriétaire : « abonnement Claude », jamais facturé, jamais de quota.
 * Aucun appel Stripe côté client : les routes /api/billing/* renvoient une URL.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AccountExportButton } from "@/components/billing/account-export-button";
import type { BillingSummary } from "@/lib/data-actions";
import { read } from "@/lib/read";
import { PAYWALL_PATH } from "@/lib/paywall";
import { PRICES } from "@/lib/plans";
import { useTakePreload } from "./preload";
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
  const takePreload = useTakePreload("billing");
  const load = () => {
    setFailed(false);
    void (takePreload() ?? read("billing-summary")).then(setS).catch(() => setFailed(true));
  };
  useEffect(load, [takePreload]);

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

  const managed = s.subscribed || s.hasCustomer;
  // Stripe peut fixer une date de fin (`cancel_at`) sans le drapeau « fin de période » : même fin.
  const ending = s.cancelAtPeriodEnd || Boolean(s.cancelAt);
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
            <div className="lab"><b>Plan</b><span>Kairo Pro : {PRICES.monthlyEur} € par mois ou {PRICES.yearlyEur} € par an, sans engagement.</span></div>
            <p className="set-static">
              {s.subscribed ? <b>Kairo Pro</b> : <b>Sans abonnement</b>}
              {s.subscribed && ending && (s.cancelAt ?? s.currentPeriodEnd) ? <span className="dim">· se termine le {fmtDate(s.cancelAt ?? s.currentPeriodEnd)}</span> : null}
              {s.subscribed && !ending && s.status === "active" && s.currentPeriodEnd ? <span className="dim">· renouvellement le {fmtDate(s.currentPeriodEnd)}</span> : null}
              {s.status === "past_due" ? <span className="dim">· paiement en attente</span> : null}
              {!s.subscribed ? <span className="dim">· l&apos;IA de Kairo est réservée aux abonnés</span> : null}
            </p>
          </div>
          {s.quota ? (
            <div className="set-field">
              <div className="lab"><b>Quotas</b><span>Consommé aujourd&apos;hui / ce mois-ci. La notation par l&apos;IA s&apos;arrête au plafond ; le reste de Kairo continue.</span></div>
              <p className="set-static sub-quotas">
                <span>{s.quota.usage.scoresToday} utilisées · {s.quota.scoresRemaining} restantes <span className="dim">sur le quota IA du jour</span></span>
                <span>{s.quota.usage.dossiersMonth} / {s.quota.limits.apply_dossiers_per_month} dossiers <span className="dim">ce mois-ci</span></span>
              </p>
            </div>
          ) : null}
          {s.quota?.capReached || s.quota?.exhausted.length ? (
            <p className="login-msg error" role="status">
              Quota atteint : la notation par l&apos;IA reprend demain (quota du jour) ou le mois prochain (plafond du mois). Le reste de Kairo continue.
            </p>
          ) : null}
          <div className="set-field">
            <div className="lab"><b>{managed ? "Gérer" : "S'abonner"}</b><span>
              {managed
                ? "Carte, factures et résiliation : tout se fait dans le portail Stripe. Résilier garde l'accès jusqu'à la fin de la période payée."
                : "Mensuel ou annuel, premier prélèvement le jour de la souscription."}
            </span></div>
            <p className="set-static">
              {managed ? (
                <button className="btn btn-ghost" disabled={!s.stripeEnabled || busy} onClick={act("/api/billing/portal")} title={s.stripeEnabled ? "" : "bientôt"}>
                  {s.stripeEnabled ? (ending ? "Reprendre" : "Gérer l'abonnement") : "Gérer — bientôt"}
                </button>
              ) : (
                <Link className="btn btn-primary" href={PAYWALL_PATH}>Voir l&apos;abonnement</Link>
              )}
            </p>
          </div>
          <div className="set-field">
            <div className="lab"><b>Tes données</b><span>Tout ce que tu as mis dans Kairo, en un fichier : candidatures, Réseau, réglages. Trois exports par jour.</span></div>
            <p className="set-static"><AccountExportButton /></p>
          </div>
          <LegalFooter className="set-legal" />
        </>
      )}
    </section>
  );
}
