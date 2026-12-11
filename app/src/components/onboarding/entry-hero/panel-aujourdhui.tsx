"use client";

import { ScoreBadge, Tile } from "@/components/ui/atoms";
import { OFFRES } from "./panel-data";

/**
 * Panneaux de /abonnement (labo entree-hero, `?panel=1..5`) : ce que l'abonnement apporte, en vrai
 * HTML de l'app (atomes Tile / ScoreBadge), sur les données de démonstration de lib/mock-data.ts
 * (mêmes offres, mêmes notes), dites comme telles par le panneau. Recopiées ici plutôt
 * qu'importées : le fichier des fixtures pèse 69 Ko.
 */
const ECHEANCES = [
  { company: "Meta", what: "Date limite", days: 4 },
  { company: "Mistral AI", what: "Date limite", days: 6 },
  { company: "Google DeepMind", what: "Date limite", days: 9 },
];
const NAV = ["Aujourd'hui", "Inbox", "Pipeline", "Échéances", "Réseau", "Mon CV"];

const DATE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

/** Panneau 1 : l'écran « Aujourd'hui », tel quel. */
export function PanelAujourdhui() {
  const today = DATE.format(new Date());
  return (
    <div className="eh-win eh-app-win">
      <aside className="eh-app-side">
        <span className="eh-app-dots"><i /><i /><i /></span>
        {NAV.map((n, i) => (
          <span key={n} className="eh-app-nav" data-on={i === 0 ? "" : undefined}>{n}</span>
        ))}
      </aside>
      <div className="eh-app-main">
        <div className="eh-app-head">
          <b>Aujourd&apos;hui</b>
          <span>{today.charAt(0).toUpperCase() + today.slice(1)} · Stages</span>
        </div>
        <div className="eh-app-cols">
          <div className="eh-app-card">
            <p className="eh-app-h">Meilleures offres</p>
            {OFFRES.map((o) => (
              <div key={o.company} className="eh-app-row">
                <Tile company={o.company} />
                <span className="eh-app-body">
                  <b>{o.title}</b>
                  <span>{o.company} · {o.where}</span>
                </span>
                <ScoreBadge score={o.score} />
              </div>
            ))}
          </div>
          <div className="eh-app-card">
            <p className="eh-app-h">Échéances</p>
            {ECHEANCES.map((e) => (
              <div key={e.company} className="eh-app-row eh-app-row-sm">
                <span className="eh-app-body">
                  <b>{e.what}</b>
                  <span>{e.company}</span>
                </span>
                <span className="eh-app-when">{e.days} j</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
