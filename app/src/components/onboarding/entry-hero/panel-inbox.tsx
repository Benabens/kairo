"use client";

import { ScoreBadge, Tile } from "@/components/ui/atoms";
import { OFFRES } from "./panel-data";

// Pourquoi chaque offre a sa note : ce qui colle (+) et ce qui manque (−). Démonstration.
const RAISONS: Record<string, [string, "+" | "−"][]> = {
  "Mistral AI": [["PyTorch et Transformers demandés", "+"], ["6 mois au printemps, tes dates", "+"]],
  "Hugging Face": [["Contributions open source", "+"], ["En télétravail depuis l'Europe", "+"]],
  "Google DeepMind": [["Python et JAX", "+"], ["Master en cours préféré", "−"]],
  Meta: [["Recherche en vision, ton projet", "+"], ["Un article publié préféré", "−"]],
};

/** Panneau 2 : l'Inbox, chaque offre notée avec ses raisons. */
export function PanelInbox() {
  return (
    <div className="eh-win eh-inbox">
      <div className="eh-win-bar">
        <span className="eh-app-dots"><i /><i /><i /></span>
        <b>Inbox</b>
        <span className="eh-chip" data-on="">À candidater</span>
        <span className="eh-chip">Note ≥ 80</span>
        <span className="eh-chip">Stages</span>
      </div>
      {OFFRES.map((o) => (
        <div key={o.company} className="eh-inbox-row">
          <Tile company={o.company} size={38} />
          <span className="eh-app-body">
            <b>{o.title}</b>
            <span>{o.company} · {o.where}</span>
            <span className="eh-why">
              {RAISONS[o.company].map(([r, sign]) => (
                <span key={r} data-sign={sign === "+" ? "plus" : "moins"}>{r}</span>
              ))}
            </span>
          </span>
          <ScoreBadge score={o.score} />
        </div>
      ))}
    </div>
  );
}
