"use client";

import { KairoMark } from "@/components/shell/brand";
import { ScoreBadge, Tile } from "@/components/ui/atoms";

/**
 * L'écran « Aujourd'hui » de l'app, en vrai HTML (atomes Tile et ScoreBadge), avec ce qu'y affiche le compte
 * de démonstration (lib/mock-data.ts) : mêmes offres, mêmes notes, mêmes étapes. Recopié plutôt qu'importé :
 * le fichier des fixtures pèse 69 Ko. Le bas file sous le bord du panneau.
 */
const OFFRES = [
  { title: "AI Research Intern (FAIR)", company: "Meta", where: "Paris, France", score: 90, left: "4 j" },
  { title: "Generative AI / Diffusion Models Intern", company: "Photoroom", where: "Paris, France", score: 87, left: "18 j" },
  { title: "Software Development Engineer Intern 2027", company: "Amazon", where: "Luxembourg", score: 84, left: "40 j" },
  { title: "Deep Learning Research Intern", company: "NVIDIA", where: "Berlin, Germany", score: 83, left: "30 j" },
];
const ECHEANCES = [
  { what: "Test HackerRank", company: "Stripe", when: "demain" },
  { what: "Entretien technique", company: "Mistral AI", when: "dans 2 j" },
  { what: "Relancer la recruteuse", company: "Hugging Face", when: "dans 4 j" },
  { what: "Relancer Léa Perrin", company: "Réseau", when: "dans 4 j" },
];
const SUIVI = [
  { company: "Stripe", title: "New Grad Software Engineer", state: "Test en ligne", ok: true },
  { company: "Cohere", title: "NLP Research Intern", state: "Réponse reçue" },
  { company: "OpenAI", title: "Applied Scientist, New Grad", state: "Envoyée" },
  { company: "Mistral AI", title: "LLM Research Intern", state: "Entretien technique", ok: true },
  { company: "Spotify", title: "Data Scientist", state: "Offre", ok: true },
];
const RESEAU = [
  { company: "Léa Perrin", what: "Lui envoyer le CV" },
  { company: "Chiara Rossi", what: "Ton contact chez Stripe" },
];
const NAV = ["Aujourd'hui", "Inbox", "Pipeline", "Entreprises", "Échéances", "Entretiens", "Entraînement", "Mon CV", "Réseau", "Courrier"];

function Body({ title, sub }: { title: string; sub: string }) {
  return (
    <span className="eh-app-body">
      <b>{title}</b>
      <span>{sub}</span>
    </span>
  );
}

export function PanelAujourdhui() {
  return (
    <div className="eh-win">
      <div className="eh-app-side">
        <KairoMark size={20} />
        {NAV.map((n, i) => (
          <span key={n} className="eh-app-nav" data-on={i === 0 ? "" : undefined}>{n}</span>
        ))}
      </div>
      <div className="eh-app-main">
        <p className="eh-app-head">Aujourd&apos;hui</p>
        <div className="eh-app-cols">
          <div className="eh-app-col">
            <div className="eh-app-card">
              <p className="eh-app-h">Meilleures offres</p>
              {OFFRES.map((o) => (
                <div key={o.company} className="eh-app-row">
                  <Tile company={o.company} />
                  <Body title={o.title} sub={`${o.company} · ${o.where}`} />
                  <ScoreBadge score={o.score} />
                  <span className="eh-app-when">{o.left}</span>
                </div>
              ))}
            </div>
            <div className="eh-app-card">
              <p className="eh-app-h">Où j&apos;en suis</p>
              {SUIVI.map((s) => (
                <div key={s.company} className="eh-app-row">
                  <Tile company={s.company} />
                  <Body title={s.company} sub={s.title} />
                  <span className="eh-app-state" data-ok={s.ok ? "" : undefined}>{s.state}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="eh-app-col">
            <div className="eh-app-card">
              <p className="eh-app-h">Échéances</p>
              {ECHEANCES.map((e) => (
                <div key={e.what} className="eh-app-row">
                  <Body title={e.what} sub={`${e.company} · ${e.when}`} />
                </div>
              ))}
            </div>
            <div className="eh-app-card">
              <p className="eh-app-h">Réseau</p>
              {RESEAU.map((r) => (
                <div key={r.company} className="eh-app-row">
                  <Body title={r.company} sub={r.what} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
