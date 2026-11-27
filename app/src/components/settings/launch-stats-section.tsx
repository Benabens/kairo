"use client";

import { useEffect, useState } from "react";
import type { LaunchStatsResult } from "@/lib/data-actions";
import { read } from "@/lib/read";
import { useTakePreload } from "./preload";
import { dayLabel, DEFINITIONS, ratio } from "@/lib/launch-stats";

const REFUSALS: Record<"forbidden" | "unavailable" | "error", string> = {
  forbidden: "Cette section est réservée au propriétaire de Kairo.",
  unavailable: "Pas encore disponible sur ce serveur : la migration 191 n'est pas appliquée.",
  error: "Les chiffres n'ont pas pu être lus. Recharge la page.",
};

/**
 * Réglages (propriétaire) → « Lancement ». Inscriptions par jour et par source, accueil fini,
 * activés, actifs à J7 (migration 191). Des agrégats seulement : aucun compte n'est nommé.
 */
export function LaunchStatsSection() {
  const [result, setResult] = useState<LaunchStatsResult | null>(null);
  const takePreload = useTakePreload("launch");

  useEffect(() => {
    let live = true;
    void (takePreload() ?? read("launch-stats")).then(
      (r) => { if (live) setResult(r); },
      () => { if (live) setResult({ ok: false, reason: "error" }); },
    );
    return () => { live = false; };
  }, [takePreload]);

  return (
    <section className="set-sect" id="lancement">
      <h2>Lancement : d&apos;où viennent les inscrits</h2>
      <p className="set-intro">
        Depuis l&apos;ouverture des inscriptions. Des chiffres seulement, aucun compte n&apos;est nommé.
      </p>
      <div aria-live="polite">
        {result === null ? (
          <p className="block-empty">Chargement…</p>
        ) : !result.ok ? (
          <p className="block-empty">{REFUSALS[result.reason]}</p>
        ) : (
          <LaunchTables stats={result.stats} />
        )}
      </div>
    </section>
  );
}

function LaunchTables({ stats }: { stats: Extract<LaunchStatsResult, { ok: true }>["stats"] }) {
  const t = stats.totals;
  return (
    <>
      <div className="stats-block">
        <h3>En tout</h3>
        <div className="stats-scroll" role="region" aria-label="Totaux du lancement" tabIndex={0}>
          <table className="stats">
            <thead>
              <tr>
                <th scope="col" className="num">Inscrits</th>
                <th scope="col" className="num">Accueil fini</th>
                <th scope="col" className="num">Activés</th>
                <th scope="col" className="num">Actifs à J7</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="num">{t.signups}</td>
                <td className="num">{ratio(t.onboarded, t.signups)}</td>
                <td className="num">{ratio(t.activated, t.signups)}</td>
                <td className="num">{ratio(t.activeJ7, t.eligibleJ7)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="stats-note">{DEFINITIONS.activated}</p>
        <p className="stats-note">{DEFINITIONS.activeJ7}</p>
      </div>

      <div className="stats-block">
        <h3>Par source</h3>
        {stats.sources.length === 0 ? (
          <p className="block-empty">Aucune inscription pour l&apos;instant.</p>
        ) : (
          <div className="stats-scroll" role="region" aria-label="Inscrits par source" tabIndex={0}>
            <table className="stats">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Campagne</th>
                  <th scope="col" className="num">Inscrits</th>
                  <th scope="col" className="num">Activés</th>
                  <th scope="col" className="num">Actifs à J7</th>
                </tr>
              </thead>
              <tbody>
                {stats.sources.map((s) => (
                  <tr key={`${s.source}|${s.campaign}`}>
                    <th scope="row">{s.source}</th>
                    <td>{s.campaign || "—"}</td>
                    <td className="num">{s.signups}</td>
                    <td className="num">{ratio(s.activated, s.signups)}</td>
                    <td className="num">{ratio(s.activeJ7, s.eligibleJ7)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="stats-note">{DEFINITIONS.source}</p>
      </div>

      <div className="stats-block">
        <h3>Par jour</h3>
        {stats.days.length === 0 ? (
          <p className="block-empty">Aucune inscription pour l&apos;instant.</p>
        ) : (
          <div className="stats-scroll" role="region" aria-label="Inscrits par jour" tabIndex={0}>
            <table className="stats">
              <thead>
                <tr>
                  <th scope="col">Jour</th>
                  <th scope="col" className="num">Inscrits</th>
                  <th scope="col" className="num">Accueil fini</th>
                  <th scope="col" className="num">Activés</th>
                </tr>
              </thead>
              <tbody>
                {stats.days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{dayLabel(d.day)}</th>
                    <td className="num">{d.signups}</td>
                    <td className="num">{d.onboarded}</td>
                    <td className="num">{d.activated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
