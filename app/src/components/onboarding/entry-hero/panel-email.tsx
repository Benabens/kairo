"use client";

import { OFFRES } from "./panel-data";

// Les couleurs de note de l'e-mail (emails/src/tokens.ts, thème « Nuit »).
const tier = (s: number) => (s >= 90 ? "hi" : s >= 75 ? "mid" : s >= 60 ? "low" : "min");
const CLOTURE = [
  { company: "Meta", title: "AI Research Intern (FAIR)", days: 4 },
  { company: "Mistral AI", title: "LLM Research Intern", days: 6 },
];

/** Panneau 5 : l'e-mail du jour, dans son thème « Nuit », tel que la boîte le reçoit. */
export function PanelEmail() {
  return (
    <div className="eh-win eh-mail">
      <div className="eh-mail-head">
        <span className="eh-mail-from"><b>Kairo</b> &lt;kairo@kairocareer.app&gt;</span>
        <span className="eh-mail-subj">Tes meilleures offres du jour</span>
        <span className="eh-mail-when">08:15</span>
      </div>
      <div className="eh-mail-body">
        <p className="eh-mail-title">Tes meilleures offres du jour</p>
        <p className="eh-mail-why">Les nouvelles offres à ton seuil de 80 ou plus, les mieux notées d&apos;abord.</p>
        <p className="eh-mail-h">Les mieux notées</p>
        {OFFRES.slice(0, 3).map((o) => (
          <div key={o.company} className="eh-mail-row">
            <span className="eh-mail-score" data-tier={tier(o.score)}>{o.score}</span>
            <span className="eh-app-body">
              <b>{o.title}</b>
              <span>{o.company} · {o.where}</span>
            </span>
          </div>
        ))}
        <p className="eh-mail-h">Clôture bientôt</p>
        {CLOTURE.map((c) => (
          <div key={c.company} className="eh-mail-row">
            <span className="eh-mail-days">{c.days} j</span>
            <span className="eh-app-body">
              <b>{c.title}</b>
              <span>{c.company}</span>
            </span>
          </div>
        ))}
        <span className="eh-mail-cta">Voir tout dans l&apos;Inbox</span>
        <p className="eh-mail-foot">Tu reçois cet e-mail une fois par jour parce que tu l&apos;as activé dans Réglages.</p>
      </div>
    </div>
  );
}
