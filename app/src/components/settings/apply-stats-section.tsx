"use client";

import { useEffect, useState } from "react";
import { doneRate, platformLines, totalOf, whyLine, type StatChannel, type StatRow } from "@/lib/apply-stats";
import type { ApplyStatsResult } from "@/lib/data-actions";
import { read } from "@/lib/read";
import { useTakePreload } from "./preload";

const PERIODS = [7, 30, 90] as const;
const CHANNELS: { id: StatChannel; title: string; note: string }[] = [
  { id: "copilot", title: "Copilote (extension, retiré le 02/12/2026)", note: "Une ligne par plateforme du formulaire. Envoyée : la page de confirmation a été vue après le clic de la personne." },
  { id: "cloud", title: "Cloud (kairo-apply)", note: "Une ligne par plateforme et par étape (une candidature passe par plusieurs). Abouti : dossier prêt, essai concluant ou envoi fait. L'envoi par le cloud est fermé." },
];
const REFUSALS: Record<"forbidden" | "unavailable" | "error", string> = {
  forbidden: "Cette section est réservée au propriétaire de Kairo.",
  unavailable: "Pas encore disponible sur ce serveur : la migration 093 n'est pas appliquée.",
  error: "Les chiffres n'ont pas pu être lus. Recharge la page.",
};

/**
 * Réglages (propriétaire) → « Candidater : réussite par plateforme ». Tous comptes confondus :
 * ce que le cloud (et l'ancien copilote) ont lancé, préparé, envoyé, et ce qui a bloqué — et pourquoi.
 * Des comptes seulement (migration 093) : aucune candidature, aucun compte n'y est nommé.
 */
export function ApplyStatsSection() {
  const [days, setDays] = useState<number>(30);
  const [result, setResult] = useState<ApplyStatsResult | null>(null);
  const takePreload = useTakePreload("applyStats");

  useEffect(() => {
    let live = true;
    // La page a lu la période par défaut (30 jours) ; une autre période se relit.
    void ((days === 30 ? takePreload() : undefined) ?? read("apply-stats", days)).then(
      (r) => { if (live) setResult(r); },
      () => { if (live) setResult({ ok: false, reason: "error" }); },
    );
    return () => { live = false; };
  }, [days, takePreload]);

  return (
    <section className="set-sect" id="candidater-plateformes">
      <h2>Candidater : réussite par plateforme</h2>
      <p className="set-intro">
        Tous comptes confondus : ce que le cloud (et l&apos;ancien copilote, retiré le 02/12) ont lancé, préparé et envoyé, et ce qui a bloqué.
        Des comptes seulement, aucune candidature n&apos;est nommée.
      </p>
      <div className="stats-period" role="group" aria-label="Période">
        {PERIODS.map((p) => (
          <button key={p} type="button" className="btn btn-ghost btn-sm" aria-pressed={days === p} onClick={() => { if (days !== p) { setResult(null); setDays(p); } }}>
            {p} derniers jours
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {result === null ? (
          <p className="block-empty">Chargement…</p>
        ) : !result.ok ? (
          <p className="block-empty">{REFUSALS[result.reason]}</p>
        ) : (
          CHANNELS.map((c) => <StatsTable key={c.id} title={c.title} note={c.note} rows={result.rows} channel={c.id} />)
        )}
      </div>
    </section>
  );
}

function StatsTable({ title, note, rows, channel }: { title: string; note: string; rows: StatRow[]; channel: StatChannel }) {
  const lines = platformLines(rows, channel);
  const total = totalOf(lines);
  // Le cloud se lit par étape : lancés, aboutis, bloqués. Ses étapes ne s'additionnent pas.
  const cloud = channel === "cloud";
  return (
    <div className="stats-block">
      <h3>{title}</h3>
      <p className="stats-note">{note}</p>
      {lines.length === 0 ? (
        <p className="block-empty">Rien de lancé sur cette période.</p>
      ) : (
        // Sur un écran étroit le tableau défile dans son cadre : il se prend au clavier.
        <div className="stats-scroll" role="region" aria-label={title} tabIndex={0}>
          <table className="stats">
            <thead>
              <tr>
                <th scope="col">{cloud ? "Plateforme et étape" : "Plateforme"}</th>
                <th scope="col" className="num">{cloud ? "Lancés" : "Lancées"}</th>
                <th scope="col" className="num">{cloud ? "Aboutis" : "Préparées"}</th>
                {cloud ? null : <th scope="col" className="num">Envoyées</th>}
                <th scope="col" className="num">{cloud ? "Taux" : "Taux d\u2019envoi"}</th>
                <th scope="col" className="num">{cloud ? "Bloqués" : "Bloquées"}</th>
                <th scope="col">Pas parti : pourquoi</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key}>
                  <th scope="row">{l.label}</th>
                  <td className="num">{l.started}</td>
                  <td className="num">{l.prepared}</td>
                  {cloud ? null : <td className="num">{l.sent}</td>}
                  <td className="num">{cloud ? doneRate(l) : l.sentRate}&nbsp;%</td>
                  <td className="num">{l.blocked}</td>
                  <td className="why">{whyLine(l)}</td>
                </tr>
              ))}
            </tbody>
            {!cloud && lines.length > 1 ? (
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td className="num">{total.started}</td>
                  <td className="num">{total.prepared}</td>
                  <td className="num">{total.sent}</td>
                  <td className="num">{total.sentRate === null ? "—" : <>{total.sentRate}&nbsp;%</>}</td>
                  <td className="num">{total.blocked}</td>
                  <td />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      )}
    </div>
  );
}
