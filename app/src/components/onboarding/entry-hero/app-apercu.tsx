"use client";

import { ScoreBadge, Tile } from "@/components/ui/atoms";

/**
 * L'écran « Aujourd'hui » de l'app, en vrai HTML (pas une capture), avec les données de
 * démonstration de l'app (lib/mock-data.ts : mêmes offres, mêmes notes, mêmes délais) et dit
 * comme tel. Recopiées ici plutôt qu'importées : le fichier des fixtures pèse 69 Ko.
 */
const OFFRES = [
  { title: "LLM Research Intern", company: "Mistral AI", where: "Paris, France", score: 96 },
  { title: "Open-Source Machine Learning Intern", company: "Hugging Face", where: "Remote (Europe)", score: 93 },
  { title: "Research Engineering Intern", company: "Google DeepMind", where: "London, United Kingdom", score: 91 },
  { title: "AI Research Intern (FAIR)", company: "Meta", where: "Paris, France", score: 90 },
];
const ECHEANCES = [
  { company: "Meta", what: "Date limite", days: 4 },
  { company: "Mistral AI", what: "Date limite", days: 6 },
  { company: "Google DeepMind", what: "Date limite", days: 9 },
];
const NAV = ["Aujourd'hui", "Inbox", "Pipeline", "Échéances", "Réseau", "Mon CV"];

const DATE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

export function AppApercu() {
  const today = DATE.format(new Date());
  return (
    <>
      <p className="eh-app-note">Aperçu de l&apos;app · données de démonstration</p>
      <div className="eh-app" aria-hidden="true">
        <div className="eh-app-win">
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
      </div>
    </>
  );
}
