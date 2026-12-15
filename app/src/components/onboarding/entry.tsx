import type { ReactNode } from "react";
import type { EntryStage } from "./entry-hero/copy";
import { HeroAbo } from "./entry-hero/hero-abo";

/**
 * Cadre de la connexion et du paiement (choix de Ben, 14 et 15/12, docs/plans/entree-hero.md) : la carte à gauche,
 * l'écran « Aujourd'hui » dans un panneau sombre à droite. La logique reste celle de login/ et abonnement/.
 */
export function EntryFrame({ stage, children }: { stage: EntryStage; children: ReactNode }) {
  return (
    <div className="onb onb-entry">
      <div className="onb-entry-grid">
        <HeroAbo stage={stage} />
        {children}
      </div>
    </div>
  );
}
