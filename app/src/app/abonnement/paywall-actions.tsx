"use client";

/**
 * Le geste de la page d'abonnement : choisir mensuel ou annuel puis ouvrir le paiement Stripe,
 * régler un paiement en échec dans le portail, ou — au retour du paiement — attendre que
 * l'abonnement arrive puis ouvrir Kairo. Aucun appel Stripe ici : les routes /api/billing/*
 * rendent une URL vers laquelle on navigue.
 */
import { useEffect, useState } from "react";
import { CONTACT_EMAIL } from "@/lib/legal";
import { PRICES, type BillingInterval } from "@/lib/plans";
import { yearlyPerMonth, type PaywallView } from "@/lib/paywall-view";
import { subscriptionArrived } from "./actions";

const CONFIRM_EVERY_MS = 2000;
const CONFIRM_TRIES = 20;

async function go(path: string, body?: unknown): Promise<void> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !json.url) throw new Error(json.error ?? "Le paiement ne répond pas pour l'instant. Réessaie dans un moment.");
  window.location.assign(json.url);
}

export function PaywallActions({ action }: { action: PaywallView["action"] }) {
  const [period, setPeriod] = useState<BillingInterval>("monthly");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (path: string, body?: unknown) => async () => {
    setBusy(true);
    setError(null);
    try {
      await go(path, body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Le paiement ne répond pas pour l'instant. Réessaie dans un moment.");
      setBusy(false);
    }
  };

  if (action === "none") return <Confirming />;
  if (action === "contact") {
    return (
      <a className="btn btn-ghost paywall-cta" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Mon compte Kairo")}`}>
        Écrire à {CONTACT_EMAIL}
      </a>
    );
  }
  if (action === "portal") {
    return (
      <>
        <button type="button" className="btn btn-primary paywall-cta" disabled={busy} onClick={run("/api/billing/portal")}>
          {busy ? "Ouverture du portail…" : "Régler mon abonnement"}
        </button>
        {error ? <p className="login-msg error" role="alert">{error}</p> : null}
      </>
    );
  }

  const price = period === "monthly" ? `${PRICES.monthlyEur} € par mois` : `${PRICES.yearlyEur} € par an`;
  return (
    <>
      <fieldset className="paywall-plans" disabled={busy}>
        <legend className="sr-only">Formule</legend>
        <label className="paywall-plan">
          <input type="radio" name="interval" value="monthly" checked={period === "monthly"} onChange={() => setPeriod("monthly")} />
          <span className="name">Mensuel</span>
          <span className="price">{PRICES.monthlyEur} € <small>par mois</small></span>
        </label>
        <label className="paywall-plan">
          <input type="radio" name="interval" value="yearly" checked={period === "yearly"} onChange={() => setPeriod("yearly")} />
          <span className="name">Annuel</span>
          <span className="price">{PRICES.yearlyEur} € <small>par an, soit {yearlyPerMonth} € par mois</small></span>
        </label>
      </fieldset>
      <button
        type="button"
        className="btn btn-primary paywall-cta"
        disabled={busy || action === "closed"}
        onClick={run("/api/billing/checkout", { interval: period })}
      >
        {busy ? "Ouverture du paiement…" : `S'abonner · ${price}`}
      </button>
      {error ? <p className="login-msg error" role="alert">{error}</p> : null}
    </>
  );
}

/** Retour du paiement : le webhook met quelques secondes. Arrivé : Kairo s'ouvre. */
function Confirming() {
  const [late, setLate] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = () => {
      tries += 1;
      subscriptionArrived()
        .then((ok) => {
          if (ok) {
            setActive(true);
            // La page se relit : abonné, elle montre la confirmation (ou l'accueil d'un nouveau compte).
            timer = setTimeout(() => window.location.reload(), 600);
          }
          else if (tries < CONFIRM_TRIES) timer = setTimeout(poll, CONFIRM_EVERY_MS);
          else setLate(true);
        })
        .catch(() => {
          if (tries < CONFIRM_TRIES) timer = setTimeout(poll, CONFIRM_EVERY_MS);
          else setLate(true);
        });
    };
    timer = setTimeout(poll, CONFIRM_EVERY_MS / 2);
    return () => clearTimeout(timer);
  }, []);

  if (active) return <p className="login-msg ok" role="status">Abonnement actif.</p>;
  if (late) {
    return (
      <p className="login-msg error" role="alert">
        Ton paiement est enregistré, mais ton accès n&apos;est pas encore ouvert. Recharge la page dans une minute&nbsp;; si rien ne
        change, écris à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    );
  }
  return (
    <p className="login-msg ok paywall-wait" role="status">
      <span className="paywall-dot" aria-hidden="true" />
      Activation en cours…
    </p>
  );
}
