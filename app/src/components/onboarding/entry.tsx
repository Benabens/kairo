import type { ReactNode } from "react";
import { KairoLockup } from "@/components/shell/brand";

const PROMISE = "Kairo relit chaque nuit les sites d'offres, garde les stages qui te correspondent et prépare tes candidatures. Rien ne part sans toi.";
const STEPS = ["Connexion", "Abonnement", "Ton profil, en sept questions passables", "Tes premières offres notées"];

/**
 * Cadre de la connexion et du paiement : à gauche ce qui va se passer (l'étape en cours
 * marquée), à droite la carte. La logique reste celle de login/ et abonnement/.
 */
export function EntryFrame({ stage, children }: { stage: "login" | "paywall"; children: ReactNode }) {
  const now = stage === "login" ? 0 : 1;
  return (
    <div className="onb onb-entry">
      <div className="onb-entry-grid">
        <aside className="onb-entry-aside" aria-label="Kairo">
          <KairoLockup height={24} />
          {/* Le titre de la page reste celui de la carte : ici, la promesse. */}
          <p className="onb-entry-title">Le bon stage, au bon moment.</p>
          <p>{PROMISE}</p>
          <ol className="onb-entry-steps" aria-label="Ce qui t'attend">
            {STEPS.map((label, i) => (
              <li key={label} data-now={i === now ? "" : undefined} aria-current={i === now ? "step" : undefined}>
                <b>{i + 1}</b>
                <span>{label}</span>
              </li>
            ))}
          </ol>
        </aside>
        {children}
      </div>
    </div>
  );
}
