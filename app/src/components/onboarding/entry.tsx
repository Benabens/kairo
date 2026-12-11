import { Suspense, type ReactNode } from "react";
import { KairoLockup } from "@/components/shell/brand";
import { EntryHeroSwitch } from "./entry-hero/switch";
import { ENTRY_PROMISE, ENTRY_STEPS, type EntryStage } from "./entry-hero/copy";

/**
 * Cadre de la connexion et du paiement : à gauche ce qui va se passer (l'étape en cours
 * marquée), à droite la carte. La logique reste celle de login/ et abonnement/.
 * Labo « entrée façon hero » (docs/plans/entree-hero.md) : `?bg=1..5` (connexion) ou `?panel=1..5` (abonnement) remplace ce côté
 * gauche par une des quatre directions ; sans paramètre, rien ne change.
 */
export function EntryFrame({ stage, children }: { stage: EntryStage; children: ReactNode }) {
  const aside = <EntryAside stage={stage} />;
  return (
    <div className="onb onb-entry">
      <div className="onb-entry-grid">
        {/* Le paramètre se lit côté client ; sans lui (ou avant lui), la promesse habituelle. */}
        <Suspense fallback={aside}>
          <EntryHeroSwitch stage={stage} aside={aside} />
        </Suspense>
        {children}
      </div>
    </div>
  );
}

function EntryAside({ stage }: { stage: EntryStage }) {
  const now = stage === "login" ? 0 : 1;
  return (
    <aside className="onb-entry-aside" aria-label="Kairo">
      <KairoLockup height={24} />
      {/* Le titre de la page reste celui de la carte : ici, la promesse. */}
      <p className="onb-entry-title">Le bon stage, au bon moment.</p>
      <p>{ENTRY_PROMISE}</p>
      <ol className="onb-entry-steps" aria-label="Ce qui t'attend">
        {ENTRY_STEPS.map((label, i) => (
          <li key={label} data-now={i === now ? "" : undefined} aria-current={i === now ? "step" : undefined}>
            <b>{i + 1}</b>
            <span>{label}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
