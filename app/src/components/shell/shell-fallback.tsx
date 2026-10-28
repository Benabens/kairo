/**
 * Le cadre de l'app pendant que le layout `(shell)` lit ses données (QA du 27/10) : sidebar et page
 * en squelette, envoyés au navigateur AVANT la réponse de la base. Sans lui, rien ne s'affichait
 * tant que le shell n'était pas lu (5 à 8 s sur la base actuelle) : depuis la landing, « Connexion »
 * semblait ne rien faire. Décoratif (aria-hidden) ; le statut lisible est celui du squelette de page.
 */
import { KairoMark } from "@/components/shell/brand";
import ShellLoading from "@/app/(shell)/loading";

const RAIL = 11;

export function ShellFallback() {
  return (
    <div className="app" aria-busy="true">
      <aside className="sidebar sbar" aria-hidden="true">
        <span className="brand">
          <KairoMark className="mark" size={32} />
        </span>
        <div className="sk-rail">
          {Array.from({ length: RAIL }).map((_, i) => (
            <span className="sk sk-side" key={i} />
          ))}
        </div>
      </aside>
      <div className="main">
        <ShellLoading />
      </div>
    </div>
  );
}
