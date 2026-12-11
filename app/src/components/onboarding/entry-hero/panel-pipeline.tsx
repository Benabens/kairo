"use client";

import { Tile } from "@/components/ui/atoms";

type Card = { company: string; role: string; meta: string };
const COLS: { name: string; cards: Card[] }[] = [
  {
    name: "Wishlist",
    cards: [
      { company: "Mistral AI", role: "LLM Research Intern", meta: "Clôture dans 6 j" },
      { company: "Google DeepMind", role: "Research Engineering Intern", meta: "Clôture dans 9 j" },
    ],
  },
  { name: "Candidaté", cards: [{ company: "Meta", role: "AI Research Intern (FAIR)", meta: "Envoyée il y a 3 j" }] },
  { name: "Entretien", cards: [{ company: "Datadog", role: "Software Engineer Intern", meta: "Entretien technique · jeudi" }] },
];

/**
 * Panneau 3 : le Pipeline qui avance. Une carte (Hugging Face) passe de « Candidaté » à
 * « Entretien » et sa ligne change avec elle ; en mouvement réduit, elle est déjà arrivée.
 */
export function PanelPipeline() {
  return (
    <div className="eh-win eh-pipe">
      <div className="eh-win-bar">
        <span className="eh-app-dots"><i /><i /><i /></span>
        <b>Pipeline</b>
        <span className="eh-win-sub">Stages · été 2027</span>
      </div>
      <div className="eh-pipe-cols">
        {COLS.map((col, i) => (
          <div key={col.name} className="eh-pipe-col">
            <p className="eh-pipe-h">
              {col.name}
              <span>{col.cards.length + (i === 1 ? 1 : 0)}</span>
            </p>
            {i === 1 ? (
              <div className="eh-pipe-card eh-pipe-move">
                <span className="eh-pipe-top">
                  <Tile company="Hugging Face" size={24} />
                  <b>Hugging Face</b>
                </span>
                <span className="eh-pipe-role">Open-Source Machine Learning Intern</span>
                <span className="eh-pipe-meta">
                  <span className="eh-pipe-avant">Envoyée il y a 6 j</span>
                  <span className="eh-pipe-apres">Entretien · mardi 10:00</span>
                </span>
              </div>
            ) : null}
            {i === 2 ? (
              <div className="eh-pipe-card eh-pipe-slot">
                <span className="eh-pipe-top"><b>Hugging Face</b></span>
                <span className="eh-pipe-role">Open-Source Machine Learning Intern</span>
                <span className="eh-pipe-meta">Entretien</span>
              </div>
            ) : null}
            {col.cards.map((c) => (
              <div key={c.company} className="eh-pipe-card">
                <span className="eh-pipe-top">
                  <Tile company={c.company} size={24} />
                  <b>{c.company}</b>
                </span>
                <span className="eh-pipe-role">{c.role}</span>
                <span className="eh-pipe-meta">{c.meta}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
