import type { ReactNode } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { ENTRY_PROMISE, ENTRY_STEPS, type Bg, type EntryStage } from "./entry-hero/copy";
import { HeroAbo } from "./entry-hero/hero-abo";
import { HeroLanding } from "./entry-hero/hero-landing";
import { HeroProduit } from "./entry-hero/hero-produit";
import { HeroVisuel } from "./entry-hero/hero-visuel";

/**
 * Cadre de la connexion et du paiement. La logique reste celle de login/ et abonnement/.
 * Abonnement : le formulaire à gauche, l'écran « Aujourd'hui » dans un panneau à droite (choix de Ben, 14/12).
 * Connexion : ce qui va se passer à gauche, la carte à droite ; labo « entrée façon hero »
 * (docs/plans/entree-hero.md) : `?bg=1..4` remplace ce côté, sans paramètre rien ne change.
 */
export function EntryFrame({ stage, bg = null, children }: { stage: EntryStage; bg?: Bg | null; children: ReactNode }) {
  return (
    <div className="onb onb-entry">
      <div className="onb-entry-grid">
        {stage === "paywall" ? <HeroAbo stage="paywall" /> : <LoginSide bg={bg} />}
        {children}
      </div>
    </div>
  );
}

function LoginSide({ bg }: { bg: Bg | null }) {
  switch (bg) {
    case "1": return <HeroLanding />;
    case "2": return <HeroAbo stage="login" />;
    case "3": return <HeroProduit />;
    case "4": return <HeroVisuel />;
    default: return <EntryAside />;
  }
}

function EntryAside() {
  return (
    <aside className="onb-entry-aside" aria-label="Kairo">
      <KairoLockup height={24} />
      {/* Le titre de la page reste celui de la carte : ici, la promesse. */}
      <p className="onb-entry-title">Le bon stage, au bon moment.</p>
      <p>{ENTRY_PROMISE}</p>
      <ol className="onb-entry-steps" aria-label="Ce qui t'attend">
        {ENTRY_STEPS.map((label, i) => (
          <li key={label} data-now={i === 0 ? "" : undefined} aria-current={i === 0 ? "step" : undefined}>
            <b>{i + 1}</b>
            <span>{label}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
