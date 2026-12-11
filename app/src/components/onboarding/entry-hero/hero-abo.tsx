"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_STEPS, stepOf, type EntryStage, type Panel } from "./copy";

// Un morceau de JS par panneau : la page n'en charge qu'un.
const PANELS: Record<Panel, ComponentType> = {
  1: dynamic(() => import("./panel-aujourdhui").then((m) => m.PanelAujourdhui)),
  2: dynamic(() => import("./panel-inbox").then((m) => m.PanelInbox)),
  3: dynamic(() => import("./panel-pipeline").then((m) => m.PanelPipeline)),
  4: dynamic(() => import("./panel-claude").then((m) => m.PanelClaude)),
  5: dynamic(() => import("./panel-email").then((m) => m.PanelEmail)),
};

// Ce que l'abonnement apporte, une phrase par panneau.
const LEDE: Record<Panel, string> = {
  1: "Chaque matin, tes meilleures offres et tes prochaines échéances, sur un seul écran.",
  2: "Chaque offre notée pour toi, avec ce qui colle et ce qui manque.",
  3: "Chaque candidature suit son chemin, de la wishlist à l'entretien.",
  4: "Kairo dans Claude : tu demandes, il cherche dans tes offres et tient ton suivi à jour.",
  5: "Chaque matin, les nouvelles offres à ton seuil, dans ta boîte.",
};

/**
 * Abonnement, round 4 : le formulaire à gauche (la carte de la page, compactée), à droite un grand
 * panneau sombre qui montre ce que l'abonnement apporte, en vrai HTML (`?panel=1..5`). Rien n'y est
 * chargé après coup : le panneau est là dès le premier affichage.
 */
export function HeroAbo({ stage, panel }: { stage: EntryStage; panel: Panel }) {
  const now = stepOf(stage);
  const Content = PANELS[panel];
  return (
    <div className="eh eh-abo" data-panel={panel}>
      <header className="eh-head">
        <KairoLockup height={22} />
        <p className="eh-step">
          Étape {now + 1} sur {ENTRY_STEPS.length}
          <span aria-hidden="true"> · </span>
          {ENTRY_STEPS[now]}
        </p>
      </header>
      <section className="eh-panel" aria-label="Ce que Kairo Pro t'apporte">
        <div className="eh-abo-copy">
          <p className="eh-title">
            Le bon stage,
            <br />
            au bon moment.
          </p>
          <p className="eh-abo-lede">{LEDE[panel]}</p>
        </div>
        <div className="eh-abo-stage" aria-hidden="true">
          <Content />
        </div>
        <p className="eh-abo-note">Données de démonstration</p>
      </section>
    </div>
  );
}
