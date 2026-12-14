import type { EntryStage } from "./copy";
import { EntryHead, EntryTitle } from "./frame";
import { PanelAujourdhui } from "./panel-aujourdhui";

/**
 * La page d'abonnement (choix de Ben du 14/12) : le formulaire à gauche, à droite un grand panneau sombre qui
 * montre l'écran « Aujourd'hui » en vrai HTML. Rien n'y est chargé après coup. La même mise en page sert
 * l'option 2 de la connexion (`/login?bg=2`).
 */
export function HeroAbo({ stage }: { stage: EntryStage }) {
  return (
    <div className="eh eh-abo" data-stage={stage}>
      <EntryHead stage={stage} />
      <section className="eh-panel" aria-label={stage === "login" ? "Ce que fait Kairo" : "Ce que Kairo Pro t'apporte"}>
        <div className="eh-abo-copy">
          <EntryTitle />
          <p className="eh-abo-lede">Chaque matin, tes meilleures offres et tes prochaines échéances, sur un seul écran.</p>
        </div>
        <div className="eh-abo-stage" aria-hidden="true">
          <PanelAujourdhui />
        </div>
        <p className="eh-demo">Données de démonstration</p>
      </section>
    </div>
  );
}
