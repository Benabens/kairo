"use client";

import { useEffect, useState } from "react";
import type { SentinelRunsResult } from "@/lib/data-actions";
import { read } from "@/lib/read";
import { useTakePreload } from "./preload";
import { formatDateTime } from "@/lib/format";
import { type HealthRun, type HealthStatus, secondsLabel, STATUS_LABELS, stepHealth } from "@/lib/sentinel-health";

const REFUSALS: Record<"forbidden" | "unavailable" | "error", string> = {
  forbidden: "Cette section est réservée au propriétaire de Kairo.",
  unavailable: "Pas encore disponible sur ce serveur : la migration 210 n'est pas appliquée.",
  error: "Les passages n'ont pas pu être lus. Recharge la page.",
};

function Mark({ status }: { status: HealthStatus }) {
  return <span className={`health-mark is-${status}`}>{STATUS_LABELS[status]}</span>;
}

/**
 * Réglages (propriétaire) → « Santé ». Les passages de la sentinelle (docs/SENTINELLE.md) :
 * l'état de chaque étape et les derniers passages. Les alertes partent par e-mail ; ici, l'historique.
 */
export function HealthSection() {
  const [result, setResult] = useState<SentinelRunsResult | null>(null);
  const takePreload = useTakePreload("sentinel");

  useEffect(() => {
    let live = true;
    void (takePreload() ?? read("sentinel-runs")).then(
      (r) => { if (live) setResult(r); },
      () => { if (live) setResult({ ok: false, reason: "error" }); },
    );
    return () => { live = false; };
  }, [takePreload]);

  return (
    <section className="set-sect" id="sante">
      <h2>Santé : la sentinelle</h2>
      <p className="set-intro">
        Toutes les heures, un compte de test parcourt Kairo comme une personne : landing, connexion,
        paiement jusqu&apos;à Stripe (sans payer), les écrans d&apos;un abonné. Deux échecs de suite
        envoient un e-mail.
      </p>
      <div aria-live="polite">
        {result === null ? (
          <p className="block-empty">Chargement…</p>
        ) : !result.ok ? (
          <p className="block-empty">{REFUSALS[result.reason]}</p>
        ) : result.runs.length === 0 ? (
          <p className="block-empty">Aucun passage pour l&apos;instant : le service n&apos;a pas encore tourné.</p>
        ) : (
          <HealthTables runs={result.runs} />
        )}
      </div>
    </section>
  );
}

function HealthTables({ runs }: { runs: HealthRun[] }) {
  const steps = stepHealth(runs);
  return (
    <>
      <div className="stats-block">
        <h3>Par étape</h3>
        <div className="stats-scroll" role="region" aria-label="État de chaque étape" tabIndex={0}>
          <table className="stats health-steps">
            <thead>
              <tr>
                <th scope="col">Étape</th>
                <th scope="col">Dernier état</th>
                <th scope="col" className="num">Au vert (24 h)</th>
                <th scope="col" className="num">Durée médiane</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => (
                <tr key={s.id}>
                  <th scope="row">
                    {s.label}
                    {s.last && s.last.status !== "ok" ? <span className="health-detail">{s.last.detail}</span> : null}
                  </th>
                  <td>{s.last ? <Mark status={s.last.status} /> : <span className="health-none">pas encore</span>}</td>
                  <td className="num">{s.ran ? `${s.ok}/${s.ran}` : "—"}</td>
                  <td className="num">{secondsLabel(s.medianMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="stats-block">
        <h3>Derniers passages</h3>
        <div className="stats-scroll" role="region" aria-label="Derniers passages de la sentinelle" tabIndex={0}>
          <table className="stats">
            <thead>
              <tr>
                <th scope="col">Passage</th>
                <th scope="col">État</th>
                <th scope="col">En panne</th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 24).map((run) => {
                const broken = run.steps.filter((s) => s.status === "fail").map((s) => s.label);
                return (
                  <tr key={run.startedAt}>
                    <th scope="row">{formatDateTime(run.startedAt)}</th>
                    <td><Mark status={run.ok ? "ok" : "fail"} /></td>
                    <td>{broken.length ? broken.join(", ") : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="stats-note">Gardés 90 jours. Le résumé du jour part par e-mail chaque matin.</p>
      </div>
    </>
  );
}
