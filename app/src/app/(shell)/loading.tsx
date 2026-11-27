import { RevealMark } from "@/components/shell/reveal-mark";

/**
 * Fallback de chargement du shell : le layout `(shell)` lit les données Supabase
 * côté serveur (`getServerBootstrapData`) — ce squelette sobre s'affiche pendant
 * ce fetch au lieu d'un écran blanc. Décoratif (aria-hidden), avec un statut
 * lisible par les lecteurs d'écran. La page qui le remplace arrive en fondu (`RevealMark`).
 */
export default function ShellLoading() {
  return (
    <div className="scroll">
      <p className="sr-only" role="status">Chargement de Kairo…</p>
      <RevealMark />
      <div className="sk-page" aria-hidden="true">
        <div className="sk sk-h1" />
        <div className="sk sk-line sk-sub" />
        <div className="sk-cards">
          {Array.from({ length: 6 }).map((_, i) => (
            <div className="sk sk-card" key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
